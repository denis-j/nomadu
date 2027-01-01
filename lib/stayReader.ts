/**
 * The script that reads along in an Airbnb page the person has opened
 * (app/(tabs)/(plans)/stay-search.tsx), and writes Nomadu's verdict on its cards.
 *
 * It reads what the page already holds: the cards on screen, and in a listing
 * the data the page came with. It loads nothing by itself, opens nothing,
 * turns no pages. What a text means is not decided here but in
 * lib/stayFinder.ts, so this stays small and that stays testable.
 *
 * Plain JavaScript in a string, for any WebKit the app runs on.
 */

export interface ReadCard {
  id: string;
  name: string;
  kind: string;
  price: string;
  rating: string;
  check_in: string | null;
  check_out: string | null;
  /** The address of its first picture, '' without one. */
  photo: string;
  seen: boolean;
}

export type PageMessage =
  | { type: 'search'; url: string; heading: string; pages: number | null; /** The search `pages` was said for: Airbnb swaps results without saying it again. */ pages_url: string | null; cards: ReadCard[] }
  | {
      type: 'listing';
      url: string;
      id: string;
      /** False while the page does not carry this listing's data (Airbnb swapped pages without loading). */
      complete: boolean;
      /** The page is still coming in: data that is missing may follow. */
      loading: boolean;
      name: string;
      kind: string;
      price: string;
      rating: number | null;
      count: number | null;
      address: string | null;
      has: number[];
      lacks: number[];
      /** The Wi-Fi entry as written, with the speed where the host had it measured. */
      wifi: string;
      topics: { name: string; label: string; count: number; text: string }[];
      reviews: string[];
      photo: string;
      /** Airbnb moves the point by a few streets. */
      lat: number | null;
      lng: number | null;
      check_in: string | null;
      check_out: string | null;
    }
  | { type: 'other'; url: string };

const isText = (v: unknown): v is string => typeof v === 'string';
const isTextOrNull = (v: unknown) => v === null || isText(v);
const isNumberOrNull = (v: unknown) => v === null || typeof v === 'number';
const isId = (v: unknown) => isText(v) && /^\d{1,25}$/.test(v);
const isList = (v: unknown, each: (x: any) => boolean) => Array.isArray(v) && v.length <= 1000 && v.every(each);

/** Every script on the page can post a message, so only one of the right shape is taken. */
export function parseMessage(data: string): PageMessage | null {
  let m: any;
  try { m = JSON.parse(data); } catch { return null; }
  if (!m || typeof m !== 'object' || !isText(m.url)) return null;
  if (m.type === 'other') return m;
  if (m.type === 'search') {
    const card = (x: any) => !!x && isId(x.id) && [x.name, x.kind, x.price, x.rating, x.photo].every(isText) && [x.check_in, x.check_out].every(isTextOrNull) && typeof x.seen === 'boolean';
    return isText(m.heading) && isNumberOrNull(m.pages) && isTextOrNull(m.pages_url) && isList(m.cards, card) ? m : null;
  }
  if (m.type === 'listing') {
    const topic = (x: any) => !!x && [x.name, x.label, x.text].every(isText) && typeof x.count === 'number';
    const number = (x: any) => typeof x === 'number';
    return isId(m.id) && typeof m.complete === 'boolean' && typeof m.loading === 'boolean' && [m.name, m.kind, m.price, m.wifi, m.photo].every(isText) && [m.address, m.check_in, m.check_out].every(isTextOrNull)
      && [m.rating, m.count, m.lat, m.lng].every(isNumberOrNull) && isList(m.has, number) && isList(m.lacks, number) && isList(m.topics, topic) && isList(m.reviews, isText) ? m : null;
  }
  return null;
}

export const STAY_READER = `(function () {
  if (window.__nomadu) return;
  var N = window.__nomadu = { marks: {} };
  var seen = {}, last = '', state = null, stateRead = false, stateUrl = null;

  function text(el) { return el ? (el.textContent || '').replace(/\\s+/g, ' ').trim() : ''; }
  function roomId(href) { var m = /\\/rooms\\/(?:[a-z]+\\/)?(\\d+)/.exec(href || ''); return m ? m[1] : null; }
  function param(href, name) { var m = new RegExp('[?&]' + name + '=([^&#]+)').exec(href || ''); return m ? decodeURIComponent(m[1]) : null; }

  // A price is drawn digit by digit for the eye and written out once for VoiceOver. That one is read.
  // Hidden within the price, that is. With a dialog open Airbnb hides the whole page from VoiceOver.
  function hidden(el, root) { var h = el.closest('[aria-hidden="true"]'); return !!h && root.contains(h); }
  function spoken(root) {
    if (!root) return '';
    var spans = root.querySelectorAll('span, button'), best = '';
    for (var i = 0; i < spans.length; i++) {
      var label = spans[i].getAttribute('aria-label') || (spans[i].children.length ? '' : spans[i].textContent) || '';
      if (/\\d/.test(label) && /[a-z]{4}/i.test(label) && !hidden(spans[i], root)) { best = label; break; }
    }
    return best.replace(/\\s+/g, ' ').trim();
  }

  function pageState() {
    if (stateRead) return state;
    var el = document.getElementById('data-deferred-state-0');
    if (!el) return null;
    stateRead = true;
    stateUrl = location.href;
    try { state = JSON.parse(el.textContent).niobeClientData.map(function (x) { return x[1] && x[1].data; }).filter(Boolean); } catch (e) { state = null; }
    return state;
  }
  function pick(get) {
    var all = pageState() || [];
    for (var i = 0; i < all.length; i++) { try { var v = get(all[i]); if (v !== undefined && v !== null) return v; } catch (e) {} }
    return null;
  }

  // Seen is what was at least half on screen, not what the page had loaded further down.
  var eye = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (!e.isIntersecting) return;
      var a = e.target.querySelector('a[href*="/rooms/"]');
      var id = a && roomId(a.getAttribute('href'));
      if (id) seen[id] = true;
    });
  }, { threshold: 0.5 });

  function mark(card, id) {
    var m = N.marks[id], tag = card.querySelector('[data-nomadu]');
    var want = m ? m.tone + '|' + m.label : '';
    if ((tag ? tag.getAttribute('data-nomadu') : '') === want) return;
    if (tag) tag.remove();
    card.style.opacity = m && m.tone === 'out' ? '0.38' : '';
    if (!m) return;
    var tone = { fits: ['#1E7B34', '#fff'], check: ['#FFF1D6', '#7A4B00'], open: ['rgba(255,255,255,.94)', '#111'], out: ['#111', '#fff'] }[m.tone];
    tag = document.createElement('div');
    tag.setAttribute('data-nomadu', want);
    tag.textContent = m.label;
    tag.style.cssText = 'position:absolute;left:20px;top:58px;z-index:3;max-width:80%;padding:6px 11px;border-radius:999px;font-size:13px;line-height:16px;font-weight:600;pointer-events:none;box-shadow:0 1px 6px rgba(0,0,0,.22);background:' + tone[0] + ';color:' + tone[1];
    if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
    card.appendChild(tag);
  }

  function search() {
    var cards = [], nodes = document.querySelectorAll('[data-testid="card-container"]');
    for (var i = 0; i < nodes.length; i++) {
      var card = nodes[i], a = card.querySelector('a[href*="/rooms/"]'), href = a && a.getAttribute('href'), id = roomId(href);
      if (!id) continue;
      if (!card.__nomaduWatched) { card.__nomaduWatched = true; eye.observe(card); }
      var rating = '', spans = card.querySelectorAll('span');
      for (var j = 0; j < spans.length && !rating; j++) {
        var s = spans[j].children.length ? '' : spans[j].textContent || '';
        if (/\\d\\s*(von|out of)\\s*5/.test(s)) rating = s;
      }
      cards.push({
        id: id,
        name: text(card.querySelector('[data-testid="listing-card-name"]')),
        kind: text(card.querySelector('[data-testid="listing-card-title"]')),
        price: spoken(card.querySelector('[data-testid="price-availability-row"]')),
        rating: rating,
        check_in: param(href, 'check_in'),
        check_out: param(href, 'check_out'),
        photo: (card.querySelector('img[src*="muscache.com"]') || {}).src || '',
        seen: !!seen[id]
      });
      mark(card, id);
    }
    var heading = '', hs = document.querySelectorAll('h1, h2');
    for (var k = 0; k < hs.length && !heading; k++) if (/\\d/.test(hs[k].textContent) && !hs[k].closest('[data-testid="card-container"]')) heading = text(hs[k]);
    var cursors = pick(function (d) { return d.presentation.staysSearch.results.paginationInfo.pageCursors; });
    return { type: 'search', url: location.href, heading: heading, pages: cursors ? cursors.length : null, pages_url: cursors ? stateUrl : null, cards: cards };
  }

  function listing(id) {
    var node = pick(function (d) { return d.node && d.node.pdpPresentation ? d.node : null; });
    // The data names its listing in base64 ("DemandStayListing:123").
    var own = false;
    try { own = !!node && roomless(atob(node.id)) === id; } catch (e) {}
    var has = [], lacks = [], topics = [], wifi = '', p = own ? node.pdpPresentation : null;
    if (p) {
      ((p.amenities && p.amenities.seeAllAmenitiesGroups) || []).forEach(function (g) {
        (g.amenities || []).forEach(function (x) {
          var m = /_(\\d+)_\\d+(?:-\\d+)?$/.exec(x.id || '');
          if (!m) return;
          (x.available === false ? lacks : has).push(Number(m[1]));
          if (m[1] === '4') wifi = (x.title || '') + ' ' + ((x.subtitle && x.subtitle.text) || '');
        });
      });
      ((p.quality && p.quality.reviewTags) || []).forEach(function (t) {
        if (t.summary && t.summary.localizedString) topics.push({ name: t.name || '', label: t.localizedName || t.name || '', count: Number(t.count) || 0, text: t.summary.localizedString });
      });
    }
    // A review is the block behind its stars; the longest text in there is the whole of it.
    var reviews = [], had = {}, stars = document.querySelectorAll('[role="img"][aria-label*="5"], [role="img"][aria-label*="Stern"], [role="img"][aria-label*="star"]');
    for (var i = 0; i < stars.length && reviews.length < 400; i++) {
      var body = stars[i].parentElement && stars[i].parentElement.nextElementSibling;
      if (!body || !/star|Stern/i.test(stars[i].getAttribute('aria-label'))) continue;
      var parts = body.querySelectorAll('span'), best = '';
      for (var j = 0; j < parts.length; j++) { var s = (parts[j].innerText || parts[j].textContent || '').trim(); if (s.length > best.length) best = s; }
      if (best && !had[best]) { had[best] = true; reviews.push(best.slice(0, 3000)); }
    }
    // The cover stands in the data, in the order the host gave; the page shows it in several sizes.
    var cover = null, at = (p && p.location) || {};
    try { cover = p.heroMedia.edges[0].node.image.uri; } catch (e) {}
    var stats = own && node.listingRatingStats ? node.listingRatingStats.overallRatingStats : null;
    return {
      type: 'listing', url: location.href, id: id, complete: own, loading: document.readyState !== 'complete',
      name: text(document.querySelector('h1')),
      kind: (p && p.overview && p.overview.title) || text(document.querySelector('h2')),
      price: spoken(document.querySelector('[data-testid="book-it-footer-price-column"]')) || spoken(document.querySelector('[data-testid="book-it-default"]')),
      rating: stats ? Number(stats.ratingAverage) || null : null,
      count: stats ? Number(stats.ratingCount) || 0 : null,
      address: (p && p.location && p.location.subtitle) || null,
      has: has, lacks: lacks, wifi: wifi, topics: topics, reviews: reviews,
      photo: cover || '',
      lat: typeof at.latitude === 'number' ? at.latitude : null, lng: typeof at.longitude === 'number' ? at.longitude : null,
      check_in: param(location.href, 'check_in'), check_out: param(location.href, 'check_out')
    };
  }
  function roomless(s) { var m = /:(\\d+)$/.exec(s); return m ? m[1] : ''; }

  function read() {
    var m, id = roomId(location.pathname);
    try { m = id ? listing(id) : /^\\/s\\//.test(location.pathname) ? search() : { type: 'other', url: location.href }; } catch (e) { return; }
    var json = JSON.stringify(m);
    if (json === last) return;
    last = json;
    window.ReactNativeWebView.postMessage(json);
  }
  N.set = function (marks) { N.marks = marks; if (!roomId(location.pathname)) { try { search(); } catch (e) {} } };
  N.again = function () { last = ''; read(); };

  // A listing opened as a page of its own brings its data along; swapped in by Airbnb's script it does not.
  document.addEventListener('click', function (e) {
    // What was scrolled past since the last look, before this tap takes it away.
    read();
    // Airbnb's own arrow leads from a listing opened as a page to its front page, and the results would be gone.
    if (roomId(location.pathname) && history.length > 1 && e.target.closest && e.target.closest('[data-testid="back-button"]')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      history.back();
      return;
    }
    var a = e.target.closest && e.target.closest('a[href*="/rooms/"]');
    if (!a || !a.closest('[data-testid="card-container"]') || !roomId(a.getAttribute('href'))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    location.href = a.href;
  }, true);
  // Back from a listing the page is shown as it was, and nothing in it has changed: say again where we are.
  window.addEventListener('pagehide', read);
  window.addEventListener('pageshow', function (e) { if (e.persisted) N.again(); });

  setInterval(read, 700);
  read();
})(); true;`;
