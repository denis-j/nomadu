import { useEffect, useState } from 'react';
import type { AccommodationOption } from '../lib/accommodationModel';
import { fetchPreviewImage } from '../lib/linkPreview';
import { photoAt, photoIn } from '../lib/stayFinder';

/** What each link answered, kept for the session: a page without a picture is not asked again and again. */
const answers = new Map<string, string | null>();

/**
 * The pictures of saved places that have a link and no picture yet, by link.
 * Undefined while one is being looked for, null when there is none.
 */
export function useLinkPictures(places: AccommodationOption[], enabled: boolean): (place: AccommodationOption) => string | null | undefined {
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const [, redraw] = useState(0);
  const missing = JSON.stringify(enabled ? places.filter((o) => !o.image_url && /^https:/i.test(o.url ?? '') && !answers.has(o.url!)).map((o) => o.url) : []);

  useEffect(() => {
    let cancelled = false;
    for (const url of JSON.parse(missing) as string[]) {
      fetchPreviewImage(url)
        .then((image) => {
          // Airbnb's comes small; its server cuts it to any width.
          const own = image && photoIn(image);
          answers.set(url, own ? photoAt(own, 'card') : image);
          if (!cancelled) redraw((n) => n + 1);
        })
        // No connection: the next visit asks again.
        .catch(() => { if (!cancelled) setFailed((f) => new Set(f).add(url)); });
    }
    return () => { cancelled = true; };
  }, [missing]);

  return (o) => {
    if (o.image_url || !enabled || !/^https:/i.test(o.url ?? '')) return o.image_url;
    return answers.has(o.url!) ? answers.get(o.url!) : failed.has(o.url!) ? null : undefined;
  };
}
