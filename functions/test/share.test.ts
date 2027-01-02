import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';

import express from 'express';

import { Timestamp, __get, __reset, __seed, getFirestore } from './fakeFirestore';
import { __storageDeleted, __storageReset, __storageFile } from './fakeStorage';
import { memberTravellerId } from '../../lib/members';
import { mergeLegs } from '../../lib/tripMerge';
import { forgetUser, join, leave, mirrorOf, newCode, refreshMirror, refreshMirrorExpense, refreshMirrorStay, preview, removeMember, setMemberCanEdit, share, sharePage, sharePageHtml, spreadProfile, unshare, updateShared, updateSharedExpenseFor, updateSharedStay } from '../src/share';
import { isTripFile, movesFile, sharedDocumentFiles, staleFiles } from '../src/documentFiles';

const LEGS = [
  { sync_id: 's1', city: 'Hanoi', country: 'Vietnam', country_code: 'VN', start_date: '2026-11-01', end_date: '2026-11-04', transport: 'flight', notes: null, sort_order: 0 },
  { sync_id: 's2', city: 'Hue', country: 'Vietnam', country_code: 'VN', start_date: '2026-11-05', end_date: '2026-11-07', transport: 'train', notes: null, sort_order: 1 },
];

const rejects = async (work: Promise<unknown>, code: string) => {
  await assert.rejects(work, (err: any) => err.code === code, `expected ${code}`);
};

beforeEach(() => {
  __reset();
  __storageReset();
  __seed('users/owner', { displayName: 'Denis' });
  __seed('users/anna', { displayName: 'Anna' });
  __seed('users/bob', {});
  __seed('users/owner/journeys/j1', {
    title: 'Vietnam',
    legs: LEGS,
    travellers: [{ sync_id: 't1', name: 'You', sort_order: 0 }],
    updated_at: Timestamp.fromDate(new Date('2026-09-01T10:00:00Z')),
    deleted: false,
  });
});

describe('sharing', () => {
  test('codes are eight readable characters and differ', () => {
    const a = newCode();
    const b = newCode();
    assert.match(a, /^[A-HJ-NP-Za-km-z2-9]{8}$/);
    assert.notEqual(a, b);
  });

  test('the owner shares a trip and gets a code; sharing again returns the same code', async () => {
    const first = await share('owner', { journeyId: 'j1' });
    assert.match(first.code, /^[A-Za-z0-9]{8}$/);
    assert.equal(first.url, `https://us-central1-nomady-dcff6.cloudfunctions.net/sharePage/${first.code}`);
    const doc = __get('shared_journeys/j1')!;
    assert.equal(doc.owner_uid, 'owner');
    assert.equal(doc.owner_name, 'Denis');
    assert.equal(doc.title, 'Vietnam');
    assert.deepEqual(doc.member_uids, []);
    assert.equal(__get(`invites/${first.code}`)!.journey_id, 'j1');

    const second = await share('owner', { journeyId: 'j1', name: 'Denis J.' });
    assert.equal(second.code, first.code);
    assert.equal(__get('shared_journeys/j1')!.owner_name, 'Denis J.');
  });

  test('only a trip that is in the cloud can be shared, and only by its owner', async () => {
    await rejects(share('owner', { journeyId: 'nope' }), 'not-found');
    await share('owner', { journeyId: 'j1' });
    __seed('users/anna/journeys/j1', { title: 'Mine too', legs: [], travellers: [], deleted: false });
    await rejects(share('anna', { journeyId: 'j1' }), 'permission-denied');
    await rejects(share('owner', { journeyId: '../x' }), 'invalid-argument');
  });

  test('the mirror carries only what members may see', () => {
    const m = mirrorOf({ title: 'T', legs: LEGS, travellers: [], deleted: false, local_id: 4, created_by: 'agent', secret: 'x' });
    assert.deepEqual(Object.keys(m).sort(), ['deleted', 'legs', 'title', 'travellers', 'updated_at']);
  });
});

describe('joining', () => {
  test('a friend previews, joins under a name, and is a member once', async () => {
    const { code } = await share('owner', { journeyId: 'j1' });
    const p = await preview('anna', { code });
    assert.equal(p.title, 'Vietnam');
    assert.equal(p.owner_name, 'Denis');
    assert.equal(p.start_date, '2026-11-01');
    assert.equal(p.end_date, '2026-11-07');
    assert.deepEqual(p.stops.map((s) => s.city), ['Hanoi', 'Hue']);
    assert.equal(p.is_member, false);

    const j = await join('anna', { code });
    assert.equal(j.journey_id, 'j1');
    let doc = __get('shared_journeys/j1')!;
    assert.deepEqual(doc.member_uids, ['anna']);
    assert.equal((doc.members as any).anna.name, 'Anna');

    await join('anna', { code, name: 'Anna B.' });
    doc = __get('shared_journeys/j1')!;
    assert.deepEqual(doc.member_uids, ['anna']);
    assert.equal((doc.members as any).anna.name, 'Anna B.');
    assert.equal((await preview('anna', { code })).is_member, true);

    // No display name anywhere: still a name.
    await join('bob', { code });
    assert.equal((__get('shared_journeys/j1')!.members as any).bob.name, 'Friend');
  });

  test('bad or dead codes, and the owner joining their own trip, are refused', async () => {
    await rejects(preview('anna', { code: 'nope' }), 'invalid-argument');
    await rejects(join('anna', { code: 'AAAAAAAA' }), 'not-found');
    const { code } = await share('owner', { journeyId: 'j1' });
    await rejects(join('owner', { code }), 'failed-precondition');
    assert.equal((await preview('owner', { code })).is_owner, true);
  });

  test('members leave; the owner leaving means unsharing', async () => {
    const { code } = await share('owner', { journeyId: 'j1' });
    await join('anna', { code });
    await join('bob', { code });
    await leave('anna', { journeyId: 'j1' });
    assert.deepEqual(__get('shared_journeys/j1')!.member_uids, ['bob']);
    assert.equal('anna' in (__get('shared_journeys/j1')!.members as any), false);

    await leave('owner', { journeyId: 'j1' });
    assert.equal(__get('shared_journeys/j1'), undefined);
    assert.equal(__get(`invites/${code}`), undefined);
    await rejects(preview('bob', { code }), 'not-found');
  });

  test('the owner can remove a friend, nobody else can, and not themselves', async () => {
    const { code } = await share('owner', { journeyId: 'j1' });
    await join('anna', { code });
    await join('bob', { code });
    await rejects(removeMember('anna', { journeyId: 'j1', memberUid: 'bob' }), 'permission-denied');
    await rejects(removeMember('owner', { journeyId: 'j1', memberUid: 'owner' }), 'failed-precondition');
    const removed = await removeMember('owner', { journeyId: 'j1', memberUid: 'anna' });
    assert.deepEqual(__get('shared_journeys/j1')!.member_uids, ['bob']);
    assert.equal('anna' in (__get('shared_journeys/j1')!.members as any), false);
    // Removed means removed: the link she has is dead, a new one replaces it.
    assert.notEqual(removed.code, code);
    assert.equal(__get('shared_journeys/j1')!.invite_code, removed.code);
    assert.equal(__get(`invites/${code}`), undefined);
    await rejects(join('anna', { code }), 'not-found');
    // The owner can still invite, with the new code.
    await join('anna', { code: removed.code });
    assert.deepEqual(__get('shared_journeys/j1')!.member_uids, ['bob', 'anna']);
  });

  test('unsharing removes the documents and their files too', async () => {
    const { code } = await share('owner', { journeyId: 'j1' });
    await join('anna', { code });
    __seed('shared_journeys/j1/documents/d1', { title: 'Passport', path: 'shared/j1/owner/all/d1.jpg', uploader_uid: 'owner' });
    __seed('shared_journeys/j1/documents/d2', { title: 'Ticket', path: 'shared/j1/owner/u/anna/d2.pdf', uploader_uid: 'anna' });
    await unshare('owner', { journeyId: 'j1' });
    assert.equal(__get('shared_journeys/j1'), undefined);
    assert.equal(__get('shared_journeys/j1/documents/d1'), undefined);
    assert.equal(__get('shared_journeys/j1/documents/d2'), undefined);
    assert.deepEqual(__storageDeleted(), ['shared/j1/owner/*']);
  });

  test('the trip is marked before its records go, and a purge that broke off can be run again', async (t) => {
    await share('owner', { journeyId: 'j1' });
    __seed('shared_journeys/j1/documents/d1', { title: 'Passport', path: 'shared/j1/owner/all/d1.jpg', uploader_uid: 'owner' });
    // The owner's phone reads the mark to tell this from a deleted document.
    let marked: unknown;
    const purge = t.mock.method(Object.getPrototypeOf(getFirestore()), 'recursiveDelete', async () => {
      marked = __get('shared_journeys/j1')!.stopping;
      throw new Error('broke off');
    });
    await assert.rejects(unshare('owner', { journeyId: 'j1' }), /broke off/);
    purge.mock.restore();
    assert.equal(marked, true);
    await share('owner', { journeyId: 'j1' });
    assert.equal(__get('shared_journeys/j1')!.stopping, false, 'shared again after all');
    await unshare('owner', { journeyId: 'j1' });
    assert.equal(__get('shared_journeys/j1'), undefined);
    assert.equal(__get('shared_journeys/j1/documents/d1'), undefined);
  });

  test('unsharing is the owner\'s alone', async () => {
    await share('owner', { journeyId: 'j1' });
    await rejects(unshare('anna', { journeyId: 'j1' }), 'permission-denied');
    assert.ok(__get('shared_journeys/j1'));
  });

  test('a deleted account disappears from every trip', async () => {
    const { code } = await share('owner', { journeyId: 'j1' });
    await join('anna', { code });
    __seed('users/anna/journeys/a1', { title: 'Anna\'s', legs: [], travellers: [], deleted: false });
    const mine = await share('anna', { journeyId: 'a1' });
    await join('owner', { code: mine.code });

    __seed('shared_journeys/a1/documents/x1', { title: 'Visa', path: 'shared/a1/anna/all/x1.jpg', uploader_uid: 'anna' });
    __seed('shared_journeys/j1/documents/d1', { title: 'Her passport', path: 'shared/j1/owner/all/d1.jpg', uploader_uid: 'anna' });
    __seed('shared_journeys/j1/documents/d2', { title: 'Owner ticket', path: 'shared/j1/owner/all/d2.jpg', uploader_uid: 'owner' });
    __seed('shared_journeys/j1/documents/d3', { title: 'Bad path', path: 'shared/other/x/all/../../z.jpg', uploader_uid: 'anna' });

    await forgetUser('anna');
    assert.equal(__get('shared_journeys/a1'), undefined);
    assert.equal(__get('shared_journeys/a1/documents/x1'), undefined);
    assert.equal(__get(`invites/${mine.code}`), undefined);
    assert.deepEqual(__get('shared_journeys/j1')!.member_uids, []);
    // What she put on the owner's trip goes with her; the owner's stays.
    assert.equal(__get('shared_journeys/j1/documents/d1'), undefined);
    assert.equal(__get('shared_journeys/j1/documents/d3'), undefined);
    assert.ok(__get('shared_journeys/j1/documents/d2'));
    // Files: her own trip wholesale, her upload on the owner's trip, and
    // nothing outside that trip even when a record points there.
    assert.deepEqual(__storageDeleted().sort(), ['shared/a1/anna/*', 'shared/j1/owner/all/d1.jpg']);
  });
});

describe('the invite preview', () => {
  test('carries a face for the owner, never their account id', async () => {
    const { code } = await share('owner', { journeyId: 'j1' });
    const seen = await preview('anna', { code });
    assert.match(seen.owner_avatar, /^[0-9a-f]{16}$/);
    assert.notEqual(seen.owner_avatar, 'owner');
    assert.equal(JSON.stringify(seen).includes('"owner"'), false);
  });
});

describe('the page', () => {
  test('shows the trip, the app link and nothing else', async () => {
    const { code } = await share('owner', { journeyId: 'j1' });
    const html = sharePageHtml(code, __get('shared_journeys/j1') as any);
    assert.match(html, /Denis invites you along/);
    assert.match(html, /<h1>Vietnam<\/h1>/);
    assert.match(html, /Hanoi/);
    assert.match(html, /🇻🇳/);
    assert.match(html, new RegExp(`href="nomady://join/${code}"`));
    // The owner's face, drawn from the hashed seed and not from their account id.
    assert.match(html, /api\.dicebear\.com\/10\.x\/thumbs\/svg\?seed=[0-9a-f]{16}&animationVariant=medium&backgroundColor=4dc1ff/);
    assert.doesNotMatch(html, /owner_uid|owner/);
  });

  test('speaks German to a German phone', async () => {
    const { code } = await share('owner', { journeyId: 'j1' });
    const html = sharePageHtml(code, __get('shared_journeys/j1') as any, true);
    assert.match(html, /<html lang="de">/);
    assert.match(html, /Denis lädt dich ein mitzukommen/);
    assert.match(html, /2 Stopps/);
    assert.match(html, /Nov/);
    assert.doesNotMatch(html, /invites|Invite code|Open in|Get Nomadu|stops/);
  });

  test('a link that leads nowhere says so in the language of the browser', async () => {
    const server = express().use(sharePage as any).listen(0);
    try {
      const { port } = server.address() as AddressInfo;
      const open = async (code: string, language: string) => {
        const res = await fetch(`http://127.0.0.1:${port}/${code}`, { headers: { 'Accept-Language': language } });
        assert.equal(res.status, 404);
        assert.match(res.headers.get('content-type')!, /charset=utf-8/i);
        return res.text();
      };
      assert.equal(await open('nope', 'de-DE,de;q=0.9,en;q=0.8'), 'Das ist keine Einladung von Nomadu.');
      assert.equal(await open('nope', 'en-US,en;q=0.9'), 'Not a Nomadu invite.');
      assert.equal(await open('abcdefgh', 'de'), 'Diese Einladung ist nicht mehr gültig.');
      assert.equal(await open('abcdefgh', 'fr'), 'This invite is no longer valid.');
    } finally {
      server.close();
    }
  });

  test('escapes what the owner typed', async () => {
    __seed('users/owner/journeys/j2', { title: '<script>alert(1)</script>', legs: [], travellers: [], deleted: false });
    const { code } = await share('owner', { journeyId: 'j2' });
    const html = sharePageHtml(code, __get('shared_journeys/j2') as any);
    assert.doesNotMatch(html, /<script>alert/);
    assert.match(html, /&lt;script&gt;/);
  });
});

describe('who a journey id belongs to', () => {
  test('an ex-member cannot take over a trip id after it was unshared', async () => {
    const { code } = await share('owner', { journeyId: 'j1' });
    await join('anna', { code });
    await unshare('owner', { journeyId: 'j1' });
    // Anna knows the id and makes a journey of her own under it.
    __seed('users/anna/journeys/j1', { title: 'Mine now', legs: [], travellers: [], deleted: false });
    await rejects(share('anna', { journeyId: 'j1' }), 'permission-denied');
    // The owner can share it again.
    await share('owner', { journeyId: 'j1' });
    assert.equal(__get('shared_journeys/j1')!.owner_uid, 'owner');
  });


  test('a deleted account gives up its claims', async () => {
    await share('owner', { journeyId: 'j1' });
    assert.ok(__get('shared_owners/j1'));
    await forgetUser('owner');
    assert.equal(__get('shared_owners/j1'), undefined);
  });
});

describe('files of shared documents', () => {
  const ALL = 'shared/j1/owner/all/d1.jpg';
  const BENS = 'shared/j1/owner/u/ben/d1.jpg';
  const at = (time: string) => `2027-01-01T${time}:00.000Z`;
  const change = (before: object | undefined, after: object | undefined, time: string) => sharedDocumentFiles.run({
    params: { journeyId: 'j1', docId: 'd1' },
    time: at(time),
    data: { before: { data: () => before }, after: { data: () => after, ref: getFirestore().doc('shared_journeys/j1/documents/d1') } },
  } as unknown as Parameters<typeof sharedDocumentFiles.run>[0]);

  test('a record that comes, goes or moves is looked after, a new name is not', () => {
    const rec = { path: ALL, title: 'Passport' };
    assert.equal(movesFile(rec, undefined), true);
    assert.equal(movesFile(undefined, rec), true);
    assert.equal(movesFile(rec, { ...rec, path: BENS }), true);
    assert.equal(movesFile(rec, { ...rec, title: 'Renamed' }), false);
  });
  test('every other file of the document goes, one that is only just coming stays', () => {
    const files = [
      { name: ALL, created: 1 },
      { name: BENS, created: 2 },
      { name: 'shared/j1/owner/u/cara/d1.jpg', created: 9 },
      { name: 'shared/j1/owner/all/d10.jpg', created: 1 },
      { name: 'shared/j2/owner/all/d1.jpg', created: 1 },
    ];
    assert.deepEqual(staleFiles(files, 'd1', 'j1', BENS, 5), [ALL]);
    assert.deepEqual(staleFiles(files, 'd1', 'j1', undefined, 5), [ALL, BENS]);
  });
  test('given to somebody and back before the function ran, the file is needed again', async () => {
    const ref = getFirestore().doc('shared_journeys/j1/documents/d1');
    __storageFile(ALL, at('10:00'));
    __storageFile(BENS, at('10:01'));
    await ref.set({ path: ALL });
    await change({ path: ALL }, { path: BENS }, '10:02');
    assert.deepEqual(__storageDeleted(), [BENS]);
    await ref.set({ path: BENS });
    await change({ path: ALL }, { path: BENS }, '10:03');
    assert.deepEqual(__storageDeleted(), [BENS, ALL]);
  });
  test('the file of an upload that was overtaken goes with the first record', async () => {
    __storageFile(ALL, at('10:00'));
    __storageFile(BENS, at('10:01'));
    await getFirestore().doc('shared_journeys/j1/documents/d1').set({ path: BENS });
    await change(undefined, { path: BENS }, '10:02');
    assert.deepEqual(__storageDeleted(), [ALL]);
  });
  test('only files of that trip, whatever a record claims', () => {
    assert.equal(isTripFile('shared/j1/owner/all/d1.jpg', 'j1'), true);
    assert.equal(isTripFile('shared/j2/owner/all/d1.jpg', 'j1'), false);
    assert.equal(isTripFile('shared/j1/../j2/owner/all/d1.jpg', 'j1'), false);
    assert.equal(isTripFile(42, 'j1'), false);
  });
});

describe('chosen faces', () => {
  test('the owner\'s and a member\'s picked avatars travel with the trip', async () => {
    __seed('users/owner', { displayName: 'Denis', avatar: 'ownerface1' });
    __seed('users/anna', { displayName: 'Anna', avatar: 'annaface2' });
    const { code } = await share('owner', { journeyId: 'j1' });
    assert.equal((await preview('bob', { code })).owner_avatar, 'ownerface1');
    await join('anna', { code });
    assert.equal((__get('shared_journeys/j1')!.members as any).anna.avatar, 'annaface2');
  });
  test('without a pick, the default face is drawn from the id, never the id itself', async () => {
    const { code } = await share('owner', { journeyId: 'j1' });
    const seen = await preview('bob', { code });
    assert.match(seen.owner_avatar, /^[0-9a-f]{16}$/);
  });
  test('a new face and name reach the trips someone is on, and the ones they share', async () => {
    __seed('users/anna', { displayName: 'Anna', avatar: 'annaface2' });
    const { code } = await share('owner', { journeyId: 'j1' });
    await join('anna', { code });
    const shared = __get('shared_journeys/j1')!;
    __seed('shared_journeys/j1', { ...shared, travellers: [{ sync_id: 't1', name: 'Anna', uid: 'anna', avatar: 'annaface2' }, { sync_id: 't0', name: 'You', uid: 'owner' }] });

    await spreadProfile('anna', { displayName: 'Anna', avatar: 'annaface2' }, { displayName: 'Anna B', avatar: 'annaface3' });
    const after = __get('shared_journeys/j1')! as any;
    assert.equal(after.members.anna.avatar, 'annaface3');
    assert.equal(after.members.anna.name, 'Anna B');
    assert.deepEqual(after.travellers[0], { sync_id: 't1', name: 'Anna B', uid: 'anna', avatar: 'annaface3' });
    assert.deepEqual(after.travellers[1], { sync_id: 't0', name: 'You', uid: 'owner' });

    await spreadProfile('owner', { displayName: 'Denis' }, { displayName: 'Denis', avatar: 'ownerface9' });
    assert.equal((await preview('bob', { code })).owner_avatar, 'ownerface9');
    assert.equal(__get('shared_journeys/j1')!.owner_name, 'Denis');
  });
  test('an unrelated profile change leaves the trips alone, including the name given on joining', async () => {
    const { code } = await share('owner', { journeyId: 'j1' });
    await join('anna', { code, name: 'Annie' });
    await spreadProfile('anna', { displayName: 'Anna', citizenship: 'DE' }, { displayName: 'Anna', citizenship: 'FR' });
    assert.equal((__get('shared_journeys/j1')!.members as any).anna.name, 'Annie');
  });
  test('an avatar value that is not a plain seed is ignored', async () => {
    __seed('users/owner', { displayName: 'Denis', avatar: 'x"><script>' });
    const { code } = await share('owner', { journeyId: 'j1' });
    assert.match((await preview('bob', { code })).owner_avatar, /^[0-9a-f]{16}$/);
  });
});

describe('friends who plan along', () => {
  const later = (iso: string) => ({ updatedAt: iso });
  const moved = [{ ...LEGS[0] }, { ...LEGS[1], city: 'Hoi An', sync_id: 's2' }, { ...LEGS[1], sync_id: 's3', start_date: '2026-11-08', end_date: '2026-11-10', city: 'Da Nang' }];

  async function sharedWithAnna() {
    const { code } = await share('owner', { journeyId: 'j1' });
    await join('anna', { code });
    return code;
  }

  test('a member follows by default and cannot change the trip', async () => {
    await sharedWithAnna();
    assert.equal((__get('shared_journeys/j1')!.members as any).anna.can_edit, undefined);
    await rejects(updateShared('anna', { journeyId: 'j1', title: 'X', legs: moved, ...later('2026-09-02T10:00:00Z') }), 'permission-denied');
  });

  test('only the owner grants and takes back the right, and only to members', async () => {
    await sharedWithAnna();
    await rejects(setMemberCanEdit('anna', { journeyId: 'j1', memberUid: 'anna', canEdit: true }), 'permission-denied');
    await rejects(setMemberCanEdit('owner', { journeyId: 'j1', memberUid: 'bob', canEdit: true }), 'not-found');
    await rejects(setMemberCanEdit('owner', { journeyId: 'j1', memberUid: 'anna', canEdit: 'yes' }), 'invalid-argument');
    await setMemberCanEdit('owner', { journeyId: 'j1', memberUid: 'anna', canEdit: true });
    assert.equal((__get('shared_journeys/j1')!.members as any).anna.can_edit, true);
    await setMemberCanEdit('owner', { journeyId: 'j1', memberUid: 'anna', canEdit: false });
    assert.equal((__get('shared_journeys/j1')!.members as any).anna.can_edit, undefined);
  });

  test('opening the invite again keeps the right', async () => {
    const code = await sharedWithAnna();
    await setMemberCanEdit('owner', { journeyId: 'j1', memberUid: 'anna', canEdit: true });
    await join('anna', { code, name: 'Annie' });
    const anna = (__get('shared_journeys/j1')!.members as any).anna;
    assert.equal(anna.can_edit, true);
    assert.equal(anna.name, 'Annie');
  });

  test('a member with the right changes the stops in the owner\'s trip and in the mirror', async () => {
    await sharedWithAnna();
    await setMemberCanEdit('owner', { journeyId: 'j1', memberUid: 'anna', canEdit: true });
    const travellersBefore = (__get('users/owner/journeys/j1')! as any).travellers;
    const res = await updateShared('anna', { journeyId: 'j1', title: 'Vietnam 2026', legs: moved, ...later('2026-09-02T10:00:00Z') });
    assert.deepEqual(res, { ok: true, stale: false });
    const own = __get('users/owner/journeys/j1')! as any;
    assert.equal(own.title, 'Vietnam 2026');
    assert.deepEqual(own.legs.map((l: any) => l.city), ['Hanoi', 'Hoi An', 'Da Nang']);
    assert.ok(own.synced_at, 'the owner\'s pull must see the change');
    assert.deepEqual(own.travellers, travellersBefore, 'travellers stay the owner\'s');
    const mirror = __get('shared_journeys/j1')! as any;
    assert.deepEqual(mirror.legs.map((l: any) => l.city), ['Hanoi', 'Hoi An', 'Da Nang']);
  });

  test('an older edit is refused as stale and changes nothing', async () => {
    await sharedWithAnna();
    await setMemberCanEdit('owner', { journeyId: 'j1', memberUid: 'anna', canEdit: true });
    const res = await updateShared('anna', { journeyId: 'j1', title: 'Old', legs: moved, ...later('2026-08-01T10:00:00Z') });
    assert.deepEqual(res, { ok: false, stale: true });
    assert.equal((__get('users/owner/journeys/j1')! as any).title, 'Vietnam');
  });

  test('stops are checked: no junk fields, no broken dates', async () => {
    await sharedWithAnna();
    await setMemberCanEdit('owner', { journeyId: 'j1', memberUid: 'anna', canEdit: true });
    await rejects(updateShared('anna', { journeyId: 'j1', legs: [{ sync_id: 'x', city: 'A', start_date: '2026-11-05', end_date: '2026-11-01' }], ...later('2026-09-02T10:00:00Z') }), 'invalid-argument');
    await rejects(updateShared('anna', { journeyId: 'j1', legs: 'nope', ...later('2026-09-02T10:00:00Z') }), 'invalid-argument');
    await updateShared('anna', { journeyId: 'j1', legs: [{ ...LEGS[0], owner_uid: 'anna', secret: 1 }], ...later('2026-09-02T10:00:00Z') });
    const leg = (__get('users/owner/journeys/j1')! as any).legs[0];
    assert.equal(leg.secret, undefined);
    assert.equal(leg.owner_uid, undefined);
  });

  test('a member who was removed loses the right with it', async () => {
    await sharedWithAnna();
    await setMemberCanEdit('owner', { journeyId: 'j1', memberUid: 'anna', canEdit: true });
    await removeMember('owner', { journeyId: 'j1', memberUid: 'anna' });
    await rejects(updateShared('anna', { journeyId: 'j1', legs: moved, ...later('2026-09-02T10:00:00Z') }), 'permission-denied');
  });

  test('a member with the right plans where to stay at a stop of the trip', async () => {
    await sharedWithAnna();
    const plan = { stop_id: 's1', status: 'options', check_in: '2026-11-01', check_out: '2026-11-04', options: [{ id: 'o1', name: 'Hanoi Loft' }], updated_at: '2026-09-02T10:00:00Z' };
    await rejects(updateSharedStay('anna', { journeyId: 'j1', plan }), 'permission-denied');
    await setMemberCanEdit('owner', { journeyId: 'j1', memberUid: 'anna', canEdit: true });
    // A stop that was removed meanwhile took its plan with it. Not an error:
    // app versions in use give up on the whole trip at "not-found".
    assert.deepEqual(await updateSharedStay('anna', { journeyId: 'j1', plan: { ...plan, stop_id: 'elsewhere' } }), { ok: false, stale: true });
    assert.equal(__get('users/owner/accommodations/elsewhere'), undefined);
    assert.deepEqual(await updateSharedStay('anna', { journeyId: 'j1', plan }), { ok: true, stale: false });
    const own = __get('users/owner/accommodations/s1')! as any;
    assert.equal(own.journey_id, 'j1');
    assert.equal(own.options[0].name, 'Hanoi Loft');
    assert.ok(own.synced_at);
    assert.equal((__get('shared_journeys/j1')! as any).accommodations.s1.options[0].name, 'Hanoi Loft');
    assert.deepEqual(await updateSharedStay('anna', { journeyId: 'j1', plan: { ...plan, updated_at: '2026-09-01T10:00:00Z' } }), { ok: false, stale: true });
  });

  test('two places added at the same time are both kept, when the edit says what it started from', async () => {
    await sharedWithAnna();
    await setMemberCanEdit('owner', { journeyId: 'j1', memberUid: 'anna', canEdit: true });
    const base = { stop_id: 's1', status: 'options', check_in: '2026-11-01', check_out: '2026-11-04', options: [{ id: 'o1', name: 'Hanoi Loft' }] };
    // Saved by the owner while Anna was without a connection, and later than her edit.
    __seed('users/owner/accommodations/s1', { ...base, journey_id: 'j1', options: [...base.options, { id: 'o2', name: 'Old Quarter' }], updated_at: Timestamp.fromDate(new Date('2026-09-03T10:00:00Z')) });
    const plan = { ...base, options: [...base.options, { id: 'o3', name: 'Lake View' }], updated_at: '2026-09-02T10:00:00Z' };
    assert.deepEqual(await updateSharedStay('anna', { journeyId: 'j1', plan, base }), { ok: true, stale: false });
    const own = __get('users/owner/accommodations/s1')! as any;
    assert.deepEqual(own.options.map((o: any) => o.id).sort(), ['o1', 'o2', 'o3']);
    assert.ok(own.updated_at.toMillis() > Date.parse('2026-09-03T10:00:00Z'));
    assert.equal((__get('shared_journeys/j1')! as any).accommodations.s1.options.length, 3);
  });

  test('a receipt goes with its expense, and with the next receipt, whoever added it', async () => {
    await sharedWithAnna();
    await setMemberCanEdit('owner', { journeyId: 'j1', memberUid: 'anna', canEdit: true });
    const expense = { id: 'e1', title: 'Dinner', amount: 42, currency: 'EUR', category: 'food', date: '2026-11-02', paid_by: null, shares: [], receipt_document_id: 'r1', source: 'receipt' };
    const receipts = () => ['r1', 'r2'].map((id) => !!__get(`shared_journeys/j1/documents/${id}`));
    __seed('users/owner/expenses/e1', { ...expense, journey_id: 'j1', stop_id: null, deleted: false, updated_at: Timestamp.fromDate(new Date('2026-09-01T10:00:00Z')) });
    __seed('shared_journeys/j1/documents/r1', { kind: 'receipt', uploader_uid: 'owner' });
    __seed('shared_journeys/j1/documents/r2', { kind: 'receipt', uploader_uid: 'anna' });
    await updateSharedExpenseFor('anna', { journeyId: 'j1', expense: { ...expense, title: 'Pho', updated_at: '2026-09-02T10:00:00Z' } });
    assert.deepEqual(receipts(), [true, true]);
    await updateSharedExpenseFor('anna', { journeyId: 'j1', expense: { ...expense, receipt_document_id: 'r2', updated_at: '2026-09-03T10:00:00Z' } });
    assert.deepEqual(receipts(), [false, true]);
    await updateSharedExpenseFor('anna', { journeyId: 'j1', expense: { ...expense, receipt_document_id: 'r2', deleted: true, updated_at: '2026-09-04T10:00:00Z' } });
    assert.deepEqual(receipts(), [false, false]);
  });

  test('events that arrive in the wrong order leave the mirror with what the owner has now', async () => {
    await sharedWithAnna();
    const now = { title: 'Dinner', amount: 50, currency: 'EUR', category: 'food', date: '2026-11-02', paid_by: null, shares: [], journey_id: 'j1', stop_id: null, deleted: false, updated_at: Timestamp.fromDate(new Date('2026-09-02T10:00:00Z')) };
    __seed('users/owner/expenses/e1', now);
    await refreshMirrorExpense('owner', 'e1', now);
    await refreshMirrorExpense('owner', 'e1', { ...now, amount: 40, updated_at: Timestamp.fromDate(new Date('2026-09-01T10:00:00Z')) });
    assert.equal((__get('shared_journeys/j1')! as any).expenses.e1.amount, 50);
  });

  test('who leaves and comes back is the person they were, also after the sharing was stopped in between', async () => {
    const travellers = [{ sync_id: 't1', name: 'You', sort_order: 0 }, { sync_id: 'typed', name: 'Anna', sort_order: 1 }];
    __seed('users/owner/journeys/j1', { ...(__get('users/owner/journeys/j1') as object), travellers });
    const rowOfAnna = () => (__get('users/owner/journeys/j1')! as any).travellers.find((t: any) => t.uid === 'anna')?.sync_id;
    const { code } = await share('owner', { journeyId: 'j1' });
    await join('anna', { code });
    assert.equal(rowOfAnna(), 'typed');
    // The mirror follows the owner's trip, as the trigger does it.
    await refreshMirror('owner', 'j1', __get('users/owner/journeys/j1')!);
    const { code: next } = await removeMember('owner', { journeyId: 'j1', memberUid: 'anna' });
    assert.equal(rowOfAnna(), undefined);
    await join('anna', { code: next, name: 'Anna B' });
    assert.equal(rowOfAnna(), 'typed');
    assert.equal((__get('shared_journeys/j1')! as any).members.anna.traveller_id, 'typed');
    await refreshMirror('owner', 'j1', __get('users/owner/journeys/j1')!);
    // Sharing stopped while Anna is on the trip: the owner's phone takes the row off, and its next edit sends that.
    await unshare('owner', { journeyId: 'j1' });
    __seed('users/owner/journeys/j1', { ...(__get('users/owner/journeys/j1') as object), travellers: travellers.slice(0, 1) });
    await join('anna', { code: (await share('owner', { journeyId: 'j1' })).code });
    assert.equal(rowOfAnna(), 'typed');
  });
});

describe('a member\'s edit, merged into the owner\'s trip', () => {
  const H = LEGS[0];
  const U = LEGS[1];
  const DN = { ...LEGS[1], sync_id: 's3', city: 'Da Nang', start_date: '2026-11-08', end_date: '2026-11-10', sort_order: 2 };
  const SG = { ...LEGS[1], sync_id: 's4', city: 'Saigon', country_code: 'VN', start_date: '2026-11-08', end_date: '2026-11-09', sort_order: 2 };
  const cities = (legs: any[]) => legs.map((l) => l.city);

  async function editor() {
    const { code } = await share('owner', { journeyId: 'j1' });
    await join('anna', { code });
    await setMemberCanEdit('owner', { journeyId: 'j1', memberUid: 'anna', canEdit: true });
  }

  test('a stale phone adding one stop does not undo what the owner added meanwhile', () => {
    // Anna last saw Hanoi, Hue; the owner (or the agent) added Saigon since.
    // Both went in after Hue; the member's lands right after it, the owner's follows.
    const merged = mergeLegs([H, U], [H, U, DN], [H, U, SG]);
    assert.deepEqual(cities(merged), ['Hanoi', 'Hue', 'Da Nang', 'Saigon']);
  });

  test('changes to different fields of the same stop both stay', () => {
    const merged = mergeLegs([H, U], [H, { ...U, notes: 'night train' }], [H, { ...U, transport: 'bus' }]);
    assert.equal(merged[1].notes, 'night train');
    assert.equal(merged[1].transport, 'bus');
  });

  test('a stop removed on either side stays removed', () => {
    assert.deepEqual(cities(mergeLegs([H, U], [H], [H, U, SG])), ['Hanoi', 'Saigon']);
    assert.deepEqual(cities(mergeLegs([H, U], [H, { ...U, notes: 'x' }], [H])), ['Hanoi']);
  });

  test('a member\'s reorder leads, the owner\'s new stops are woven in', () => {
    // Saigon was added after Hue, so it stays right after Hue.
    const merged = mergeLegs([H, U], [U, H], [H, U, SG]);
    assert.deepEqual(cities(merged), ['Hue', 'Saigon', 'Hanoi']);
  });

  test('a stop that only moved along is no edit of it: a longer stay there is kept', () => {
    // Here Hanoi got a day longer, which moved Hue and Da Nang; there Da Nang got three more days.
    const mine = [{ ...H, end_date: '2026-11-05' }, { ...U, start_date: '2026-11-06', end_date: '2026-11-08' }, { ...DN, start_date: '2026-11-09', end_date: '2026-11-11' }];
    const merged = mergeLegs([H, U, DN], mine, [H, U, { ...DN, end_date: '2026-11-13' }]);
    assert.deepEqual(merged.map((l) => [l.start_date, l.end_date]), [
      ['2026-11-01', '2026-11-05'],
      ['2026-11-06', '2026-11-08'],
      ['2026-11-09', '2026-11-14'],
    ]);
    assert.equal('days' in merged[0], false);
  });

  test('the whole trip moved here, one stop longer there', () => {
    const mine = [{ ...H, start_date: '2026-12-01', end_date: '2026-12-04' }, { ...U, start_date: '2026-12-05', end_date: '2026-12-07' }];
    const merged = mergeLegs([H, U], mine, [{ ...H, end_date: '2026-11-06' }, { ...U, start_date: '2026-11-07', end_date: '2026-11-09' }]);
    assert.deepEqual(merged.map((l) => [l.start_date, l.end_date]), [['2026-12-01', '2026-12-06'], ['2026-12-07', '2026-12-09']]);
  });

  test('the merged trip is newer than what it replaces, also when that came from a clock that runs ahead', async () => {
    await editor();
    const ahead = new Date(Date.now() + 600_000);
    __seed('users/owner/journeys/j1', { ...(__get('users/owner/journeys/j1') as object), updated_at: Timestamp.fromDate(ahead) });
    await updateShared('anna', { journeyId: 'j1', legs: [H, U, DN], base: { title: 'Vietnam', legs: [H, U] }, updatedAt: '2026-09-02T10:00:00Z' });
    const own = __get('users/owner/journeys/j1')! as any;
    assert.deepEqual(cities(own.legs), ['Hanoi', 'Hue', 'Da Nang']);
    assert.ok(own.updated_at.toMillis() > ahead.getTime());
  });

  test('the dates are chained again from the first stop', () => {
    const merged = mergeLegs([H, U], [H, { ...U, start_date: '2026-11-05', end_date: '2026-11-10' }], [H, U, SG]);
    assert.deepEqual(merged.map((l) => [l.start_date, l.end_date]), [
      ['2026-11-01', '2026-11-04'],
      ['2026-11-05', '2026-11-10'],
      ['2026-11-11', '2026-11-12'],
    ]);
    assert.deepEqual(merged.map((l) => l.sort_order), [0, 1, 2]);
  });

  test('with a base, an old phone clock no longer decides: only the change goes in', async () => {
    await editor();
    // The agent added Saigon to the owner's trip after Anna's phone last looked.
    __seed('users/owner/journeys/j1', { ...__get('users/owner/journeys/j1')!, legs: [H, U, SG], updated_at: Timestamp.fromDate(new Date('2026-09-05T10:00:00Z')) });
    const res = await updateShared('anna', {
      journeyId: 'j1',
      title: 'Vietnam',
      legs: [H, { ...U, notes: 'night train' }],
      base: { title: 'Vietnam', legs: [H, U] },
      updatedAt: '2026-09-02T10:00:00Z',
    });
    assert.deepEqual(res, { ok: true, stale: false });
    const own = __get('users/owner/journeys/j1')! as any;
    assert.deepEqual(cities(own.legs), ['Hanoi', 'Hue', 'Saigon']);
    assert.equal(own.legs[1].notes, 'night train');
    assert.equal(own.title, 'Vietnam');
    assert.deepEqual(cities((__get('shared_journeys/j1')! as any).legs), ['Hanoi', 'Hue', 'Saigon']);
  });

  test('the title changes only if the member changed it', async () => {
    await editor();
    __seed('users/owner/journeys/j1', { ...__get('users/owner/journeys/j1')!, title: 'Vietnam 2026' });
    await updateShared('anna', { journeyId: 'j1', title: 'Vietnam', legs: [H, U], base: { title: 'Vietnam', legs: [H, U] }, updatedAt: '2026-09-02T10:00:00Z' });
    assert.equal((__get('users/owner/journeys/j1')! as any).title, 'Vietnam 2026');
    await updateShared('anna', { journeyId: 'j1', title: 'Nord nach Süd', legs: [H, U], base: { title: 'Vietnam', legs: [H, U] }, updatedAt: '2026-09-02T10:00:00Z' });
    assert.equal((__get('users/owner/journeys/j1')! as any).title, 'Nord nach Süd');
  });

  test('a long title survives a friend adding a stop', async () => {
    const long = 'Südostasien mit Anna, Lukas und Marie im Winter 2027';
    __seed('users/owner/journeys/j1', { ...__get('users/owner/journeys/j1')!, title: long });
    await editor();
    await updateShared('anna', { journeyId: 'j1', title: long, legs: [H, U], base: { title: long, legs: [H] }, updatedAt: '2026-09-02T10:00:00Z' });
    assert.equal((__get('users/owner/journeys/j1')! as any).title, long);
  });
});

describe('the mirror follows the owner\'s trip', () => {
  test('whoever wrote the owner\'s trip, the mirror gets it', async () => {
    await share('owner', { journeyId: 'j1' });
    const own = { ...__get('users/owner/journeys/j1')!, title: 'By the agent', legs: [LEGS[0]] };
    __seed('users/owner/journeys/j1', own);
    await refreshMirror('owner', 'j1', own);
    const mirror = __get('shared_journeys/j1')! as any;
    assert.equal(mirror.title, 'By the agent');
    assert.equal(mirror.legs.length, 1);
    assert.equal(mirror.owner_uid, 'owner', 'sharing itself is untouched');
  });

  test('an event that arrives late does not bring an older trip back', async () => {
    await share('owner', { journeyId: 'j1' });
    const older = __get('users/owner/journeys/j1')!;
    __seed('users/owner/journeys/j1', { ...older, title: 'Newer' });
    await refreshMirror('owner', 'j1', older);
    assert.equal((__get('shared_journeys/j1')! as any).title, 'Newer');
    // Nor does a late "deleted" take down a trip that is there.
    await refreshMirror('owner', 'j1', { ...older, deleted: true });
    assert.ok(__get('shared_journeys/j1'));
  });

  test('deleting a shared trip takes its documents, files and invite along', async () => {
    const { code } = await share('owner', { journeyId: 'j1' });
    await join('anna', { code });
    __seed('shared_journeys/j1/documents/d1', { title: 'Passport', path: 'shared/j1/owner/d1.pdf' });
    const gone = { ...__get('users/owner/journeys/j1')!, deleted: true };
    __seed('users/owner/journeys/j1', gone);
    // The owner's phone may have marked the mirror itself before this runs.
    __seed('shared_journeys/j1', { ...__get('shared_journeys/j1')!, deleted: true });
    await refreshMirror('anna', 'j1', gone);
    assert.ok(__get('shared_journeys/j1/documents/d1'), 'only the owner\'s own trip counts');
    await refreshMirror('owner', 'j1', gone);
    assert.equal(__get('shared_journeys/j1'), undefined);
    assert.equal(__get('shared_journeys/j1/documents/d1'), undefined);
    assert.equal(__get(`invites/${code}`), undefined);
    assert.deepEqual(__storageDeleted(), ['shared/j1/owner/*']);
    await refreshMirror('owner', 'j1', gone);
  });

  test('shared again, the friends get the places to stay that did not change meanwhile', async () => {
    const plan = { journey_id: 'j1', stop_id: 's1', status: 'options', options: [{ id: 'o1', name: 'Loft' }], local_id: 7, updated_at: Timestamp.fromDate(new Date('2026-09-02T10:00:00Z')), deleted: false };
    __seed('users/owner/accommodations/s1', plan);
    __seed('users/owner/accommodations/s2', { ...plan, stop_id: 's2', deleted: true });
    __seed('users/owner/accommodations/x1', { ...plan, journey_id: 'j9' });
    await share('owner', { journeyId: 'j1' });
    await unshare('owner', { journeyId: 'j1' });
    await share('owner', { journeyId: 'j1' });
    const stays = (__get('shared_journeys/j1')! as any).accommodations;
    assert.deepEqual(Object.keys(stays), ['s1']);
    const entry = stays.s1;
    assert.equal(entry.local_id, undefined);
    await refreshMirrorStay('owner', 's1', plan);
    assert.deepEqual((__get('shared_journeys/j1')! as any).accommodations.s1, entry, 'the same as the live copy');
  });

  test('not a trip that is not shared, and not someone else\'s mirror', async () => {
    await refreshMirror('owner', 'j1', __get('users/owner/journeys/j1'));
    assert.equal(__get('shared_journeys/j1'), undefined);
    await share('owner', { journeyId: 'j1' });
    await refreshMirror('anna', 'j1', { title: 'Hijack', legs: [], travellers: [] });
    assert.equal((__get('shared_journeys/j1')! as any).title, 'Vietnam');
  });

  test('a plan of the owner\'s reaches the mirror, and leaves it when deleted', async () => {
    await share('owner', { journeyId: 'j1' });
    const plan = { journey_id: 'j1', stop_id: 's1', status: 'options', check_in: '2026-11-01', check_out: '2026-11-04', options: [{ id: 'o1', name: 'Loft' }], local_id: 7, updated_at: Timestamp.fromDate(new Date('2026-09-02T10:00:00Z')), deleted: false };
    await refreshMirrorStay('owner', 's1', plan);
    const entry = (__get('shared_journeys/j1')! as any).accommodations.s1;
    assert.equal(entry.options[0].name, 'Loft');
    assert.equal(entry.id, 's1');
    assert.equal(entry.local_id, undefined);
    assert.equal(entry.updated_at, '2026-09-02T10:00:00.000Z');
    await refreshMirrorStay('owner', 's1', { ...plan, deleted: true });
    assert.deepEqual((__get('shared_journeys/j1')! as any).accommodations, {});
  });
});

describe('members on the owner\'s trip', () => {
  const travellers = () => (__get('users/owner/journeys/j1')! as any).travellers as any[];
  const stamp = () => (__get('users/owner/journeys/j1')! as any).updated_at.toMillis();

  test('a name the owner gave a friend stays, the face still follows', async () => {
    const { code } = await share('owner', { journeyId: 'j1' });
    await join('anna', { code, name: 'Anna' });
    __seed('users/owner/journeys/j1', {
      ...__get('users/owner/journeys/j1')!,
      travellers: travellers().map((t) => (t.uid === 'anna' ? { ...t, name: 'Schwesterherz', renamed: true } : t)),
    });
    await refreshMirror('owner', 'j1', __get('users/owner/journeys/j1'));
    __seed('users/anna', { displayName: 'Anna B', avatar: 'annaface3' });
    await spreadProfile('anna', { displayName: 'Anna' }, { displayName: 'Anna B', avatar: 'annaface3' });
    await join('anna', { code, name: 'Anna B' });
    for (const list of [travellers(), (__get('shared_journeys/j1')! as any).travellers as any[]]) {
      const anna = list.find((t) => t.uid === 'anna');
      assert.equal(anna.name, 'Schwesterherz');
      assert.equal(anna.avatar, 'annaface3');
    }
  });

  test('joining puts the friend on the owner\'s trip and in the mirror, under an id every phone agrees on', async () => {
    const { code } = await share('owner', { journeyId: 'j1' });
    const before = stamp();
    await join('anna', { code, name: 'Anna' });
    const anna = travellers().find((t) => t.uid === 'anna');
    assert.equal(anna.name, 'Anna');
    assert.equal(anna.sync_id, memberTravellerId('j1', 'anna'));
    assert.equal(stamp(), before, 'an edit the owner made offline still wins');
    await refreshMirror('owner', 'j1', __get('users/owner/journeys/j1'));
    assert.ok((__get('shared_journeys/j1')! as any).travellers.some((t: any) => t.uid === 'anna'));
    await join('anna', { code, name: 'Anna' });
    assert.equal(travellers().filter((t) => t.uid === 'anna').length, 1, 'once');
  });

  test('a name the owner typed in is taken over, not doubled', async () => {
    __seed('users/owner/journeys/j1', { ...__get('users/owner/journeys/j1')!, travellers: [{ sync_id: 't1', name: 'You', sort_order: 0 }, { sync_id: 't2', name: 'anna', sort_order: 1 }] });
    const { code } = await share('owner', { journeyId: 'j1' });
    await join('anna', { code, name: 'Anna' });
    assert.deepEqual(travellers().map((t) => [t.sync_id, t.uid ?? null]), [['t1', null], ['t2', 'anna']]);
  });

  test('removed or gone, the friend is off the trip, not left behind as a name', async () => {
    const { code } = await share('owner', { journeyId: 'j1' });
    await join('anna', { code });
    await join('bob', { code, name: 'Bob' });
    await removeMember('owner', { journeyId: 'j1', memberUid: 'anna' });
    assert.deepEqual(travellers().map((t) => t.uid ?? null), [null, 'bob']);
    await leave('bob', { journeyId: 'j1' });
    assert.deepEqual(travellers().map((t) => t.name), ['You']);
  });

  test('a new name reaches the owner\'s trip as well', async () => {
    const { code } = await share('owner', { journeyId: 'j1' });
    await join('anna', { code, name: 'Anna' });
    await spreadProfile('anna', { displayName: 'Anna' }, { displayName: 'Anna K.' });
    assert.equal(travellers().find((t) => t.uid === 'anna').name, 'Anna K.');
  });
});
