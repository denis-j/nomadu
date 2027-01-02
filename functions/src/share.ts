/**
 * Inviting friends to a trip.
 *
 * One person plans, the others come along: a shared journey is a mirror of
 * the owner's journey document at `shared_journeys/{journeyId}`, which the
 * owner's phone keeps up to date on every push and which the members'
 * phones follow live. Members read; only the owner writes; the membership
 * itself is written here, through the Admin SDK, so nobody can add
 * themselves to a trip without the invite code.
 *
 * The code is in `invites/{code}`, closed to clients. It is short enough to
 * read out at a table and long enough that guessing one is not a plan
 * (54^8, no ambiguous letters). Anyone with the code can join; that is what
 * an invite link is. Revoking is `unshareJourney`, which deletes both
 * documents, and the members' phones tombstone their copies.
 *
 * `sharePage` is the same trip as a web page, for the friend who does not
 * have the app yet: the itinerary, a button into the app, a button to the
 * store. It shows what the owner chose to share by making the link, and
 * nothing about the owner's timeline, visas or documents.
 */

import { randomInt } from 'node:crypto';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { HttpsError, onCall, onRequest, type CallableRequest } from 'firebase-functions/v2/https';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import * as logger from 'firebase-functions/logger';
import { avatarSeed } from '../../lib/avatarSeed';
import {
  ACCOMMODATION_STATUSES,
  AccommodationValidationError,
  MAX_OPTIONS,
  type AccommodationBooking,
  type AccommodationOption,
  type AccommodationRequirements,
  type AccommodationStatus,
} from '../../lib/accommodationModel';
import { MAX_ACTIVITIES_PER_JOURNEY, normalizeActivity, type ActivityFields } from '../../lib/activityModel';
import { MAX_EXPENSES_PER_JOURNEY, normalizeExpense, type ExpenseFields } from '../../lib/expenseModel';
import { memberTravellerId, withMember, withoutMember } from '../../lib/members';
import { mergeLegs, mergePlan } from '../../lib/tripMerge';
import { stampAfter } from './stamp';
import { todayAt } from './userToday';

const REGION = 'us-central1';
export const SHARED = 'shared_journeys';
export const INVITES = 'invites';
/**
 * Who first shared a journey id, kept after unsharing. Without it, an
 * ex-member who knows the id could create a journey of their own under it,
 * share it first, and become the owner of that id: the real owner's next
 * share then failed with "Not your trip". Closed to clients.
 */
export const SHARED_OWNERS = 'shared_owners';
export const SHARE_BASE = 'https://us-central1-nomady-dcff6.cloudfunctions.net/sharePage';
export const APP_SCHEME = 'nomady';
export const STORE_URL = 'https://nomadu.app';
const MAX_MEMBERS = 20;
/** No 0/O, 1/I/l: a code has to survive being read out loud. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
const CODE_LENGTH = 8;
const CODE = /^[A-Za-z0-9]{8}$/;

export function newCode(): string {
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

export function inviteUrl(code: string): string {
  return `${SHARE_BASE}/${code}`;
}

function requireUid(request: CallableRequest): string {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'You must be signed in.');
  return uid;
}

function cleanName(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 40) : fallback;
}

/** A trip's title, as long as the app lets one be; a person's name (cleanName) is shorter. */
function cleanTitle(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 80) : fallback;
}

function cleanCode(value: unknown): string {
  const code = typeof value === 'string' ? value.trim() : '';
  if (!CODE.test(code)) throw new HttpsError('invalid-argument', 'That is not an invite code.');
  return code;
}

function cleanId(value: unknown): string {
  const id = typeof value === 'string' ? value.trim() : '';
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new HttpsError('invalid-argument', 'Unknown trip.');
  return id;
}

/** The fields of a journey document that members get to see. */
export function mirrorOf(journey: FirebaseFirestore.DocumentData) {
  return {
    title: String(journey.title ?? 'Trip'),
    legs: Array.isArray(journey.legs) ? journey.legs : [],
    travellers: Array.isArray(journey.travellers) ? journey.travellers : [],
    updated_at: journey.updated_at instanceof Timestamp ? journey.updated_at : Timestamp.now(),
    deleted: journey.deleted === true,
  };
}

async function ownerName(uid: string, given: unknown): Promise<string> {
  const profile = await getFirestore().doc(`users/${uid}`).get();
  return cleanName(given, cleanName(profile.get('displayName'), 'A friend'));
}

/** A picked face as stored on the profile: a plain DiceBear seed, or nothing. */
function cleanAvatar(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(value) ? value : null;
}

/** The face someone picked in the app (a DiceBear seed), if any. */
async function profileAvatar(uid: string): Promise<string | null> {
  return cleanAvatar((await getFirestore().doc(`users/${uid}`).get()).get('avatar'));
}

interface SharedDoc {
  owner_uid: string;
  owner_name: string;
  invite_code: string;
  member_uids: string[];
  /** `traveller_id`: the row they had on an earlier visit, when it was not the one derived from their account. */
  members: Record<string, { name: string; joined_at: Timestamp; avatar?: string; can_edit?: boolean; traveller_id?: string }>;
  owner_avatar?: string;
  title: string;
  legs: any[];
  travellers: any[];
  updated_at: Timestamp;
  deleted: boolean;
}

// ─── The four calls ──────────────────────────────────────────────────────────
// Each is a plain function on (uid, data) so the tests can call it without
// the Functions runtime; the callables below only unwrap the request.

/** Owner: make the trip shareable (or return the existing code). */
export async function share(uid: string, data: { journeyId?: unknown; name?: unknown }) {
  const journeyId = cleanId(data.journeyId);
  const db = getFirestore();
  const journey = await db.doc(`users/${uid}/journeys/${journeyId}`).get();
  if (!journey.exists || journey.get('deleted') === true) {
    throw new HttpsError('not-found', 'This trip is not in the cloud yet. Check your connection and try again.');
  }
  const ref = db.collection(SHARED).doc(journeyId);
  const existing = await ref.get();
  if (existing.exists && existing.get('owner_uid') !== uid) throw new HttpsError('permission-denied', 'Not your trip.');
  const claim = db.collection(SHARED_OWNERS).doc(journeyId);
  const claimed = await claim.get();
  if (claimed.exists && claimed.get('owner_uid') !== uid) throw new HttpsError('permission-denied', 'Not your trip.');
  if (!claimed.exists) await claim.set({ owner_uid: uid, created_at: Timestamp.now() });

  const code = existing.exists && typeof existing.get('invite_code') === 'string' ? (existing.get('invite_code') as string) : newCode();
  const name = await ownerName(uid, data.name);
  const avatar = await profileAvatar(uid);
  // Activities reach the mirror only through the Functions (the owner's
  // phone may not write that field), so the ones planned before sharing are
  // copied in here; from now on the trigger keeps them current.
  const planned = await db.collection(`users/${uid}/activities`).where('journey_id', '==', journeyId).get();
  const activities = Object.fromEntries(planned.docs
    .filter((d) => d.get('deleted') !== true)
    .map((d) => [d.id, activityMirrorEntry(d.id, d.data())]));
  // Expenses the same way: paid before sharing, split with the friends now.
  const paid = await db.collection(`users/${uid}/expenses`).where('journey_id', '==', journeyId).get();
  const expenses = Object.fromEntries(paid.docs
    .filter((d) => d.get('deleted') !== true)
    .map((d) => [d.id, expenseMirrorEntry(d.id, d.data())]));
  // And where to stay: the phone only sends the plans again once one changed,
  // so a trip shared a second time stayed without them.
  const stays = await db.collection(`users/${uid}/accommodations`).where('journey_id', '==', journeyId).get();
  const accommodations = Object.fromEntries(stays.docs
    .filter((d) => d.get('deleted') !== true)
    .map((d) => [d.id, stayMirrorEntry(d.id, d.data())]));
  await ref.set(
    {
      owner_uid: uid,
      owner_name: name,
      ...(avatar && { owner_avatar: avatar }),
      invite_code: code,
      member_uids: existing.exists ? existing.get('member_uids') ?? [] : [],
      members: existing.exists ? existing.get('members') ?? {} : {},
      // Left over from an unshare that broke off halfway.
      ...(existing.get('stopping') === true && { stopping: false }),
      ...mirrorOf(journey.data()!),
      accommodations,
      activities,
      expenses,
    },
    { merge: true },
  );
  await db.collection(INVITES).doc(code).set({ journey_id: journeyId, owner_uid: uid, created_at: Timestamp.now() }, { merge: true });
  logger.info('journey shared', { uid, journeyId });
  return { code, url: inviteUrl(code) };
}

async function loadInvite(code: string): Promise<{ journeyId: string; shared: FirebaseFirestore.DocumentSnapshot }> {
  const db = getFirestore();
  const invite = await db.collection(INVITES).doc(code).get();
  if (!invite.exists) throw new HttpsError('not-found', 'This invite is no longer valid.');
  const journeyId = String(invite.get('journey_id'));
  const shared = await db.collection(SHARED).doc(journeyId).get();
  if (!shared.exists || shared.get('deleted') === true) throw new HttpsError('not-found', 'This trip is no longer shared.');
  return { journeyId, shared };
}

/** Anyone signed in with a code: what the trip is, before joining. */
export async function preview(uid: string, data: { code?: unknown }) {
  const code = cleanCode(data.code);
  const { journeyId, shared } = await loadInvite(code);
  const x = shared.data() as SharedDoc;
  const legs = x.legs ?? [];
  const isOwner = x.owner_uid === uid;
  const isMember = (x.member_uids ?? []).includes(uid);
  return {
    // Not a secret any more: document files cannot be listed and each one
    // sits behind its own random id, which only members read from the
    // records; taking the id over after an unshare is stopped by the claim
    // in SHARED_OWNERS. Builds already out open the trip with it.
    journey_id: journeyId,
    title: x.title,
    owner_name: x.owner_name,
    // The invite screen draws the owner's face from this, the same seed the
    // trip's own traveller row uses once you are on it.
    // The invite screen draws the owner's face from this, the same seed the
    // trip's own traveller row uses once you are on it. Hashed, so the
    // invite never carries the owner's account id.
    owner_avatar: ownerAvatar(x),
    start_date: legs[0]?.start_date ?? null,
    end_date: legs.length ? legs[legs.length - 1].end_date : null,
    stops: legs.map((l: any) => ({
      city: String(l.city ?? ''),
      country_code: String(l.country_code ?? ''),
      start_date: String(l.start_date ?? ''),
      end_date: String(l.end_date ?? ''),
    })),
    members: (x.member_uids ?? []).length,
    is_owner: isOwner,
    is_member: isMember,
  };
}

/** Come along: become a member, under the name the others will see. */
export async function join(uid: string, data: { code?: unknown; name?: unknown }) {
  const code = cleanCode(data.code);
  const { journeyId, shared } = await loadInvite(code);
  const x = shared.data() as SharedDoc;
  if (x.owner_uid === uid) throw new HttpsError('failed-precondition', 'This is your own trip.');
  const profile = await getFirestore().doc(`users/${uid}`).get();
  const avatar = await profileAvatar(uid);
  const name = cleanName(data.name, cleanName(profile.get('displayName'), 'Friend'));
  const kept = (await getFirestore().collection(SHARED_OWNERS).doc(journeyId).get()).get('rows')?.[uid];
  const row: string | null = typeof kept === 'string' ? kept : null;
  // Read and write in one transaction: two people joining at the same moment
  // each wrote the member list they had read, and one of them vanished from
  // it; parallel joins could also go past MAX_MEMBERS.
  await getFirestore().runTransaction(async (tx) => {
    const fresh = (await tx.get(shared.ref)).data() as SharedDoc | undefined;
    if (!fresh) throw new HttpsError('not-found', 'This trip is no longer shared.');
    const uids = [...(fresh.member_uids ?? [])];
    const members = { ...(fresh.members ?? {}) };
    if (!uids.includes(uid)) {
      if (uids.length >= MAX_MEMBERS) throw new HttpsError('resource-exhausted', 'This trip is full.');
      uids.push(uid);
    }
    members[uid] = {
      name,
      joined_at: members[uid]?.joined_at ?? Timestamp.now(),
      ...(avatar && { avatar }),
      // Opening the link again must not take away what the owner granted.
      ...(members[uid]?.can_edit === true && { can_edit: true }),
      ...(row && { traveller_id: row }),
    };
    // Their row right away, not only once the owner's trip has been copied
    // over: until then their own phone did not know whose debts are theirs.
    tx.update(shared.ref, { member_uids: uids, members, travellers: withMember(fresh.travellers ?? [], journeyId, { uid, name, avatar, row }) });
  });
  await changeOwnTravellers(x.owner_uid, journeyId, (t) => withMember(t, journeyId, { uid, name, avatar, row }));
  logger.info('journey joined', { uid, journeyId });
  return { journey_id: journeyId, title: x.title, owner_name: x.owner_name };
}

/**
 * Someone is about to leave who had taken over a name the owner typed in.
 * What they paid and owe is filed under that row's id, so it is noted for the
 * day they come back: with a new id their debts were nobody's. Kept with the
 * claim on the trip, which no phone reads and which outlives the sharing.
 */
async function keepRow(journeyId: string, x: SharedDoc, uid: string): Promise<void> {
  const row = (x.travellers ?? []).find((t) => t?.uid === uid)?.sync_id;
  if (typeof row !== 'string' || row === memberTravellerId(journeyId, uid)) return;
  await getFirestore().collection(SHARED_OWNERS).doc(journeyId).set({ owner_uid: x.owner_uid, rows: { [uid]: row } }, { merge: true });
}

/** Member: step off. Owner: stop sharing altogether. */
export async function leave(uid: string, data: { journeyId?: unknown }) {
  const journeyId = cleanId(data.journeyId);
  const ref = getFirestore().collection(SHARED).doc(journeyId);
  const shared = await ref.get();
  if (!shared.exists) return { ok: true };
  const x = shared.data() as SharedDoc;
  if (x.owner_uid === uid) return unshare(uid, { journeyId });
  await keepRow(journeyId, x, uid);
  const members = { ...(x.members ?? {}) };
  delete members[uid];
  await ref.update({ member_uids: (x.member_uids ?? []).filter((m) => m !== uid), members });
  await changeOwnTravellers(x.owner_uid, journeyId, (t) => withoutMember(t, uid));
  return { ok: true };
}

/**
 * The travellers on the owner's own journey, changed here when someone
 * joins, leaves or is removed, so the trip lists them on every phone even
 * while the owner's is off; the mirror follows (refreshMirror). The stamp
 * stays as it is: an edit the owner made offline must still win over this
 * when it comes in, and the owner's phone adds or drops the same member on
 * its own (syncJourneyMembers), under the same traveller id.
 */
async function changeOwnTravellers(ownerUid: string, journeyId: string, change: (travellers: any[]) => any[]): Promise<void> {
  const ref = getFirestore().doc(`users/${ownerUid}/journeys/${journeyId}`);
  const snap = await ref.get();
  if (!snap.exists || snap.get('deleted') === true) return;
  const before = Array.isArray(snap.get('travellers')) ? (snap.get('travellers') as any[]) : [];
  const after = change(before);
  if (after === before) return;
  await ref.update({ travellers: after, synced_at: FieldValue.serverTimestamp() });
}

/**
 * A shared trip, gone for good: the mirror, its document records and every
 * file uploaded to it. Deleting only the mirror left the `documents`
 * subcollection and the files (passports, tickets) behind, still readable
 * by anyone who had been on the trip.
 */
async function purgeShared(journeyId: string, ownerUid: string): Promise<void> {
  const db = getFirestore();
  const ref = db.collection(SHARED).doc(journeyId);
  // The records go before the trip does. The owner's phone, still listening,
  // must not take that for someone deleting the documents one by one. The
  // trip itself stays until last, so a purge that fails can be run again.
  await ref.set({ stopping: true }, { merge: true });
  await db.recursiveDelete(ref);
  try {
    await getStorage().bucket().deleteFiles({ prefix: `shared/${journeyId}/${ownerUid}/` });
  } catch (err) {
    // The records are gone, so the app no longer points at the files; they
    // are orphans now, which is worth a loud log but not a failed unshare.
    logger.error('shared files not deleted', { journeyId, err: String(err) });
  }
}

/**
 * What a member put on someone else's trip, for when they leave it for good
 * (account deletion): their document records and the files behind them.
 */
async function purgeUploads(journeyId: string, uid: string): Promise<void> {
  const db = getFirestore();
  const mine = await db.collection(`${SHARED}/${journeyId}/documents`).where('uploader_uid', '==', uid).get();
  for (const d of mine.docs) {
    const path = d.get('path');
    // Only files of this trip: the path is written by a client.
    if (typeof path === 'string' && path.startsWith(`shared/${journeyId}/`) && !path.includes('..')) {
      try {
        await getStorage().bucket().file(path).delete();
      } catch (err) {
        logger.error('uploaded file not deleted', { journeyId, err: String(err) });
      }
    }
    await d.ref.delete();
  }
}

/**
 * Owner: one friend off the trip. Their phone drops it the moment the
 * document changes. The invite code is replaced as well: the old one is in
 * their app and in their link, and with it they could simply join again.
 * The owner's phones pick the new code up from the mirror.
 */
export async function removeMember(uid: string, data: { journeyId?: unknown; memberUid?: unknown }) {
  const journeyId = cleanId(data.journeyId);
  const memberUid = typeof data.memberUid === 'string' && data.memberUid.trim() ? data.memberUid.trim() : '';
  if (!memberUid) throw new HttpsError('invalid-argument', 'Whom?');
  const ref = getFirestore().collection(SHARED).doc(journeyId);
  const shared = await ref.get();
  if (!shared.exists) throw new HttpsError('not-found', 'This trip is not shared.');
  const x = shared.data() as SharedDoc;
  if (x.owner_uid !== uid) throw new HttpsError('permission-denied', 'Not your trip.');
  if (memberUid === uid) throw new HttpsError('failed-precondition', 'You cannot remove yourself; stop sharing instead.');
  await keepRow(journeyId, x, memberUid);
  const members = { ...(x.members ?? {}) };
  delete members[memberUid];
  const db = getFirestore();
  const code = newCode();
  await db.collection(INVITES).doc(code).set({ journey_id: journeyId, owner_uid: uid, created_at: Timestamp.now() });
  await ref.update({ member_uids: (x.member_uids ?? []).filter((m) => m !== memberUid), members, invite_code: code });
  await Promise.all([
    typeof x.invite_code === 'string' ? db.collection(INVITES).doc(x.invite_code).delete() : null,
    changeOwnTravellers(uid, journeyId, (t) => withoutMember(t, memberUid)),
  ]);
  logger.info('member removed', { uid, journeyId });
  return { ok: true, code, url: inviteUrl(code) };
}

// ─── Friends who plan along ─────────────────────────────────────────────────
// By default a member follows the trip. The owner can let one of them plan
// too, after they joined: that member's phone then edits the trip like its
// own, and sends each change here. The owner's journey document is the one
// written, as the agent API does, so the owner's phones take it over on
// their next pull; the mirror gets it at once for everyone else. Inviting,
// removing, granting and stopping the sharing stay the owner's.

const MAX_LEGS = 80;
const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** Owner: let a member plan along, or stop them. */
export async function setMemberCanEdit(uid: string, data: { journeyId?: unknown; memberUid?: unknown; canEdit?: unknown }) {
  const journeyId = cleanId(data.journeyId);
  const memberUid = typeof data.memberUid === 'string' ? data.memberUid.trim() : '';
  if (!memberUid) throw new HttpsError('invalid-argument', 'Whom?');
  if (typeof data.canEdit !== 'boolean') throw new HttpsError('invalid-argument', 'Yes or no?');
  const canEdit = data.canEdit;
  const ref = getFirestore().collection(SHARED).doc(journeyId);
  await getFirestore().runTransaction(async (tx) => {
    const fresh = (await tx.get(ref)).data() as SharedDoc | undefined;
    if (!fresh) throw new HttpsError('not-found', 'This trip is not shared.');
    if (fresh.owner_uid !== uid) throw new HttpsError('permission-denied', 'Not your trip.');
    const me = fresh.members?.[memberUid];
    if (!me || !(fresh.member_uids ?? []).includes(memberUid)) throw new HttpsError('not-found', 'They are not on this trip.');
    const entry = { ...me };
    if (canEdit) entry.can_edit = true;
    else delete entry.can_edit;
    tx.update(ref, { members: { ...fresh.members, [memberUid]: entry } });
  });
  logger.info('member edit right changed', { uid, journeyId, canEdit });
  return { ok: true, can_edit: canEdit };
}

/** A member who may plan: the shared trip and its owner, or an error. */
async function editableBy(uid: string, journeyId: string): Promise<SharedDoc> {
  const shared = await getFirestore().collection(SHARED).doc(journeyId).get();
  if (!shared.exists || shared.get('deleted') === true) throw new HttpsError('not-found', 'This trip is no longer shared.');
  const x = shared.data() as SharedDoc;
  if (!(x.member_uids ?? []).includes(uid)) throw new HttpsError('permission-denied', 'You are not on this trip.');
  if (x.members?.[uid]?.can_edit !== true) throw new HttpsError('permission-denied', 'Only the owner can change this trip.');
  return x;
}

function str(value: unknown, max: number): string | null {
  return typeof value === 'string' ? value.slice(0, max) : null;
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** The stops as a phone sends them, reduced to the known fields and checked. */
export function cleanLegs(value: unknown): any[] {
  if (!Array.isArray(value) || value.length > MAX_LEGS) throw new HttpsError('invalid-argument', 'Those are not stops.');
  return value.map((l: any, i) => {
    const syncId = str(l?.sync_id, 64);
    const start = str(l?.start_date, 10);
    const end = str(l?.end_date, 10);
    const city = str(l?.city, 120);
    if (!syncId || !city || !start || !end || !YMD.test(start) || !YMD.test(end) || end < start) {
      throw new HttpsError('invalid-argument', `Stop ${i + 1} is incomplete.`);
    }
    return {
      sync_id: syncId,
      city,
      country: str(l.country, 120) ?? '',
      country_code: (str(l.country_code, 2) ?? '').toUpperCase(),
      latitude: num(l.latitude),
      longitude: num(l.longitude),
      start_date: start,
      end_date: end,
      transport: str(l.transport, 30),
      notes: str(l.notes, 2000),
      sort_order: num(l.sort_order) ?? i,
    };
  });
}

function stampOf(value: unknown): Date {
  const date = typeof value === 'string' ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) throw new HttpsError('invalid-argument', 'When?');
  // A phone clock far ahead would win every later conflict.
  const limit = Date.now() + 5 * 60 * 1000;
  return date.getTime() > limit ? new Date(limit) : date;
}

/**
 * A member with the right: the title and the stops, as their phone has them
 * now, and the version of the trip their edit started from (`base`). Only
 * what they changed against that base goes into the owner's trip, stop by
 * stop, so a phone that had not seen the owner's or the agent's latest
 * changes cannot replace them with its own older list. The travellers stay
 * the owner's.
 *
 * App versions from before `base` send the whole list only; for those an
 * edit older than the owner's is still refused as stale and the phone takes
 * the newer version from the mirror.
 */
export async function updateShared(uid: string, data: { journeyId?: unknown; title?: unknown; legs?: unknown; updatedAt?: unknown; base?: unknown }) {
  const journeyId = cleanId(data.journeyId);
  const x = await editableBy(uid, journeyId);
  const title = cleanTitle(data.title, x.title);
  const legs = cleanLegs(data.legs);
  const base = baseOf(data.base);
  const updatedAt = Timestamp.fromDate(stampOf(data.updatedAt));
  const db = getFirestore();
  const own = db.doc(`users/${x.owner_uid}/journeys/${journeyId}`);
  const mirror = db.collection(SHARED).doc(journeyId);
  const result = await db.runTransaction(async (tx) => {
    const current = await tx.get(own);
    if (!current.exists || current.get('deleted') === true) throw new HttpsError('not-found', 'This trip is gone.');
    if (base) {
      const now = stampAfter(current.get('updated_at'));
      const currentLegs = Array.isArray(current.get('legs')) ? (current.get('legs') as any[]) : [];
      const currentTitle = String(current.get('title') ?? x.title);
      const merged = {
        title: title !== base.title ? title : currentTitle,
        legs: mergeLegs(base.legs, legs, currentLegs),
      };
      tx.update(own, { ...merged, updated_at: now, synced_at: FieldValue.serverTimestamp() });
      tx.update(mirror, { ...merged, updated_at: now });
      return { ok: true, stale: false };
    }
    const theirs = current.get('updated_at');
    if (theirs instanceof Timestamp && theirs.toMillis() >= updatedAt.toMillis()) return { ok: false, stale: true };
    tx.update(own, { title, legs, updated_at: updatedAt, synced_at: FieldValue.serverTimestamp() });
    tx.update(mirror, { title, legs, updated_at: updatedAt });
    return { ok: true, stale: false };
  });
  logger.info('shared trip edited by member', { uid, journeyId, merged: !!base, stale: result.stale });
  return result;
}

/** The version a member's edit started from, as their phone sends it; null from older app versions. */
function baseOf(value: unknown): { title: string; legs: any[] } | null {
  if (!value || typeof value !== 'object') return null;
  const b = value as { title?: unknown; legs?: unknown };
  // A base that does not hold up is no reason to lose the edit: the whole
  // list then goes in the old way, guarded by the clock.
  try {
    return { title: cleanTitle(b.title, ''), legs: cleanLegs(b.legs) };
  } catch {
    return null;
  }
}

/** The fields of a plan a phone sends, or sent as its base, checked for their shape only. */
function planFields(p: Record<string, unknown>) {
  return {
    needed: p.needed !== false,
    status: (ACCOMMODATION_STATUSES as readonly string[]).includes(p.status as string) ? (p.status as AccommodationStatus) : 'open',
    check_in: str(p.check_in, 10) ?? '',
    check_out: str(p.check_out, 10) ?? '',
    requirements: (p.requirements && typeof p.requirements === 'object' ? p.requirements : {}) as AccommodationRequirements,
    options: (Array.isArray(p.options) ? p.options.filter((o) => typeof o?.id === 'string').slice(0, 40) : []) as AccommodationOption[],
    selected_option_id: str(p.selected_option_id, 64),
    booking: (p.booking && typeof p.booking === 'object' ? p.booking : null) as AccommodationBooking | null,
    notes: str(p.notes, 4000),
  };
}

/**
 * A member with the right: one stop's accommodation plan, the same way as the
 * stops. With the version it was edited from (`base`) only what they changed
 * goes into the owner's plan, place by place; app versions from before that
 * send the whole plan, and an edit older than the owner's is refused as stale.
 */
export async function updateSharedStay(uid: string, data: { journeyId?: unknown; plan?: unknown; base?: unknown }) {
  const journeyId = cleanId(data.journeyId);
  const x = await editableBy(uid, journeyId);
  const p = (data.plan ?? {}) as Record<string, unknown>;
  const stopId = cleanId(p.stop_id ?? p.id);
  // The stop was removed meanwhile, and its plan with it: the trip as it is
  // now wins. Not an error, app versions in use take "not-found" as the whole
  // trip being gone and drop everything else they had to send.
  if (!(x.legs ?? []).some((l: any) => l?.sync_id === stopId)) return { ok: false, stale: true };
  const sent = { journey_id: journeyId, stop_id: stopId, ...planFields(p), deleted: p.deleted === true };
  if (!YMD.test(sent.check_in) || !YMD.test(sent.check_out)) throw new HttpsError('invalid-argument', 'Dates?');
  if (JSON.stringify(sent).length > 200_000) throw new HttpsError('invalid-argument', 'That plan is too big.');
  const base = data.base && typeof data.base === 'object' ? planFields(data.base as Record<string, unknown>) : null;
  const sentAt = Timestamp.fromDate(stampOf(p.updated_at));
  const db = getFirestore();
  const own = db.doc(`users/${x.owner_uid}/accommodations/${stopId}`);
  const mirror = db.collection(SHARED).doc(journeyId);
  const result = await db.runTransaction(async (tx) => {
    // Firestore wants every read of a transaction before its first write.
    const current = await tx.get(own);
    const fresh = (await tx.get(mirror)).data() ?? {};
    const theirs = current.exists ? current.get('updated_at') : null;
    let plan = sent;
    let updatedAt = sentAt;
    if (base) {
      // Merged, so it is a version of its own, later than both it came from.
      updatedAt = stampAfter(theirs);
      if (current.exists && current.get('deleted') !== true && !sent.deleted) {
        plan = { ...sent, ...mergePlan(base, planFields(sent), planFields(current.data()!)) };
        if (plan.options.length > MAX_OPTIONS) throw new HttpsError('resource-exhausted', `At most ${MAX_OPTIONS} options per stop. Remove one first.`);
      }
    } else if (theirs instanceof Timestamp && theirs.toMillis() >= sentAt.toMillis()) return { ok: false, stale: true };
    const stored = { ...plan, updated_at: updatedAt };
    tx.set(own, { ...stored, synced_at: FieldValue.serverTimestamp() });
    const map = { ...((fresh.accommodations ?? {}) as Record<string, unknown>) };
    if (plan.deleted) delete map[stopId];
    else map[stopId] = stayMirrorEntry(stopId, stored);
    tx.update(mirror, { accommodations: map });
    return { ok: true, stale: false };
  });
  logger.info('shared stay edited by member', { uid, journeyId, stale: result.stale });
  return result;
}

const ACTIVITY_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * The stop of an activity or expense a member sends. One that is no longer
 * on the trip stays if the stored entry already names it (the app shows such
 * an entry as not placed), otherwise the entry is not placed. Refusing it
 * made entries of a removed stop impossible to change or delete.
 */
function stopOf(x: SharedDoc, sent: unknown, stored: unknown): string | null {
  if (typeof sent !== 'string' || !sent) return null;
  return sent === stored || (x.legs ?? []).some((l: any) => l?.sync_id === sent) ? sent : null;
}

/**
 * One activity as the friends see it in the mirror: the stored fields and
 * nothing else, with the stamp as text. Built from a fixed list rather than
 * by spreading the document, so whatever else a phone wrote (a local id)
 * stays with the owner. The member's write and the owner's trigger both go
 * through here, so the trigger finds its own entry unchanged and skips.
 */
export function activityMirrorEntry(id: string, x: FirebaseFirestore.DocumentData) {
  const updatedAt = x.updated_at instanceof Timestamp ? x.updated_at.toDate().toISOString()
    : typeof x.updated_at === 'string' ? x.updated_at : new Date().toISOString();
  return {
    id,
    journey_id: String(x.journey_id ?? ''),
    stop_id: typeof x.stop_id === 'string' ? x.stop_id : null,
    title: String(x.title ?? ''),
    category: x.category ?? 'other',
    status: x.status ?? 'idea',
    place: x.place ?? null,
    address: x.address ?? null,
    latitude: x.latitude ?? null,
    longitude: x.longitude ?? null,
    url: x.url ?? null,
    price: x.price ?? null,
    currency: x.currency ?? null,
    notes: x.notes ?? null,
    source: x.source ?? 'manual',
    source_url: x.source_url ?? null,
    image_url: x.image_url ?? null,
    sort_order: typeof x.sort_order === 'number' && Number.isFinite(x.sort_order) ? x.sort_order : 0,
    updated_at: updatedAt,
    deleted: x.deleted === true,
  };
}

/**
 * A member with the right: one activity, added, changed or deleted. Each
 * activity is its own record with its own stamp, so two friends adding
 * ideas to the same city never clash, and only an edit to the same
 * activity can lose to a newer one (refused as stale; the phone then takes
 * the newer version from the mirror).
 */
export async function updateSharedActivityFor(uid: string, data: { journeyId?: unknown; activity?: unknown }) {
  const journeyId = cleanId(data.journeyId);
  const x = await editableBy(uid, journeyId);
  const a = (data.activity && typeof data.activity === 'object' ? data.activity : {}) as Record<string, unknown>;
  const id = typeof a.id === 'string' ? a.id.trim() : '';
  if (!ACTIVITY_ID.test(id)) throw new HttpsError('invalid-argument', 'Which activity?');
  let fields: ActivityFields;
  try {
    fields = normalizeActivity(a);
  } catch (err) {
    if (err instanceof AccommodationValidationError) throw new HttpsError('invalid-argument', err.message);
    throw err;
  }
  const deleted = a.deleted === true;
  const sortOrder = typeof a.sort_order === 'number' && Number.isFinite(a.sort_order) ? a.sort_order : 0;
  const updatedAt = Timestamp.fromDate(stampOf(a.updated_at));

  const db = getFirestore();
  const own = db.doc(`users/${x.owner_uid}/activities/${id}`);
  const mirror = db.collection(SHARED).doc(journeyId);
  const result = await db.runTransaction(async (tx) => {
    // Firestore wants every read of a transaction before its first write.
    const current = await tx.get(own);
    const fresh = (await tx.get(mirror)).data() ?? {};
    // An id is only good for this trip: a guessed or reused one must not
    // reach into another journey of the owner's.
    if (current.exists && current.get('journey_id') !== journeyId) throw new HttpsError('permission-denied', 'That activity is not on this trip.');
    const theirs = current.exists ? current.get('updated_at') : null;
    if (theirs instanceof Timestamp && theirs.toMillis() >= updatedAt.toMillis()) return { ok: false, stale: true };
    const map = { ...((fresh.activities ?? {}) as Record<string, unknown>) };
    const isNew = !(id in map) && (!current.exists || current.get('deleted') === true);
    if (isNew && !deleted && Object.keys(map).length >= MAX_ACTIVITIES_PER_JOURNEY) {
      throw new HttpsError('resource-exhausted', `A trip can hold at most ${MAX_ACTIVITIES_PER_JOURNEY} activities.`);
    }
    const record = { journey_id: journeyId, stop_id: stopOf(x, a.stop_id, current.get('stop_id')), ...fields, sort_order: sortOrder, deleted };
    tx.set(own, { ...record, updated_at: updatedAt, synced_at: FieldValue.serverTimestamp() });
    if (deleted) delete map[id];
    else map[id] = activityMirrorEntry(id, { ...record, updated_at: updatedAt });
    tx.update(mirror, { activities: map });
    return { ok: true, stale: false };
  });
  logger.info('shared activity edited by member', { uid, journeyId, deleted, stale: result.stale });
  return result;
}

/**
 * One expense as the friends see it in the mirror: the stored fields and
 * nothing else, with the stamp as text, built from a fixed list like an
 * activity's entry.
 */
export function expenseMirrorEntry(id: string, x: FirebaseFirestore.DocumentData) {
  const updatedAt = x.updated_at instanceof Timestamp ? x.updated_at.toDate().toISOString()
    : typeof x.updated_at === 'string' ? x.updated_at : new Date().toISOString();
  const shares = Array.isArray(x.shares)
    ? x.shares
      .filter((s: any) => s && typeof s.traveller_id === 'string' && typeof s.amount === 'number')
      .map((s: any) => ({ traveller_id: s.traveller_id, amount: s.amount }))
    : [];
  return {
    id,
    journey_id: String(x.journey_id ?? ''),
    stop_id: typeof x.stop_id === 'string' ? x.stop_id : null,
    title: String(x.title ?? ''),
    amount: typeof x.amount === 'number' ? x.amount : 0,
    currency: String(x.currency ?? ''),
    paid_by: typeof x.paid_by === 'string' ? x.paid_by : null,
    shares,
    date: String(x.date ?? ''),
    category: x.category ?? 'other',
    notes: x.notes ?? null,
    receipt_document_id: typeof x.receipt_document_id === 'string' ? x.receipt_document_id : null,
    source: x.source ?? 'manual',
    updated_at: updatedAt,
    deleted: x.deleted === true,
  };
}

/**
 * Who an expense may name: the travellers of the trip, and those who have
 * left it since. What was split with them stays split with them, so they are
 * still in the trip's expenses, and in one entered offline before the phone
 * heard that they left (their id says which trip they were on).
 */
function expensePeople(x: SharedDoc, journeyId: string, stored: unknown[]): (id: string) => boolean {
  const ids = new Set((Array.isArray(x.travellers) ? x.travellers : []).map((t: any) => t?.sync_id));
  for (const e of stored as { paid_by?: unknown; shares?: unknown }[]) {
    if (e?.paid_by) ids.add(e.paid_by);
    if (Array.isArray(e?.shares)) for (const s of e.shares) ids.add(s?.traveller_id);
  }
  const member = memberTravellerId(journeyId, '');
  return (id) => ids.has(id) || (id.startsWith(member) && id.length > member.length);
}

/**
 * A member with the right: one expense, added, changed or deleted. Same
 * shape as an activity's edit: its own record, its own stamp, an older
 * edit of the same one refused as stale. Who paid and who shares must be
 * people of the trip (expensePeople); a deletion is not held up by it.
 */
export async function updateSharedExpenseFor(uid: string, data: { journeyId?: unknown; expense?: unknown }) {
  const journeyId = cleanId(data.journeyId);
  const x = await editableBy(uid, journeyId);
  const e = (data.expense && typeof data.expense === 'object' ? data.expense : {}) as Record<string, unknown>;
  const id = typeof e.id === 'string' ? e.id.trim() : '';
  if (!ACTIVITY_ID.test(id)) throw new HttpsError('invalid-argument', 'Which expense?');
  // The app always sends a date. Without one it is today's, by the clock of the stop that is running.
  const timezone = e.date === undefined ? (await getFirestore().doc(`users/${uid}`).get()).get('timezone') : null;
  let fields: ExpenseFields;
  try {
    fields = normalizeExpense(e, null, { today: todayAt(x.legs ?? [], typeof timezone === 'string' ? timezone : null) });
  } catch (err) {
    if (err instanceof AccommodationValidationError) throw new HttpsError('invalid-argument', err.message);
    throw err;
  }
  const deleted = e.deleted === true;
  const updatedAt = Timestamp.fromDate(stampOf(e.updated_at));

  const db = getFirestore();
  const own = db.doc(`users/${x.owner_uid}/expenses/${id}`);
  const mirror = db.collection(SHARED).doc(journeyId);
  const result = await db.runTransaction(async (tx) => {
    const current = await tx.get(own);
    const fresh = (await tx.get(mirror)).data() ?? {};
    if (current.exists && current.get('journey_id') !== journeyId) throw new HttpsError('permission-denied', 'That expense is not on this trip.');
    const theirs = current.exists ? current.get('updated_at') : null;
    if (theirs instanceof Timestamp && theirs.toMillis() >= updatedAt.toMillis()) return { ok: false, stale: true };
    const map = { ...((fresh.expenses ?? {}) as Record<string, unknown>) };
    if (!deleted) {
      const known = expensePeople(x, journeyId, [...Object.values(map), current.data()]);
      if (fields.paid_by && !known(fields.paid_by)) throw new HttpsError('invalid-argument', 'paid_by is not a traveller of this trip.');
      if (fields.shares.some((s) => !known(s.traveller_id))) throw new HttpsError('invalid-argument', 'A share names someone who is not on this trip.');
    }
    const record = { journey_id: journeyId, stop_id: stopOf(x, e.stop_id, current.get('stop_id')), ...fields, deleted };
    const isNew = !(id in map) && (!current.exists || current.get('deleted') === true);
    if (isNew && !deleted && Object.keys(map).length >= MAX_EXPENSES_PER_JOURNEY) {
      throw new HttpsError('resource-exhausted', `A trip can hold at most ${MAX_EXPENSES_PER_JOURNEY} expenses.`);
    }
    // The photo of its receipt goes with it, or with the next one, whoever
    // added it. The file follows its record (documentFiles.ts).
    const receiptId = current.exists ? current.get('receipt_document_id') : null;
    if (typeof receiptId === 'string' && ACTIVITY_ID.test(receiptId) && (deleted || record.receipt_document_id !== receiptId)) {
      const receipt = await tx.get(mirror.collection('documents').doc(receiptId));
      if (receipt.get('kind') === 'receipt') tx.delete(receipt.ref);
    }
    tx.set(own, { ...record, updated_at: updatedAt, synced_at: FieldValue.serverTimestamp() });
    if (deleted) delete map[id];
    else map[id] = expenseMirrorEntry(id, { ...record, updated_at: updatedAt });
    tx.update(mirror, { expenses: map });
    return { ok: true, stale: false };
  });
  logger.info('shared expense edited by member', { uid, journeyId, deleted, stale: result.stale });
  return result;
}

// ─── The mirror follows the owner's trip ────────────────────────────────────
// The owner's phone used to be the only one writing the mirror, and only
// for edits made on it: what the agent wrote, or another of the owner's
// devices, reached the owner's trip but never the friends, who then planned
// on (and wrote back) a version days old. Now every write to the owner's
// trip or its plans is copied here, whoever made it.

/** The owner's journey, as it is now, into its mirror if it has one. */
export async function refreshMirror(uid: string, journeyId: string, journey: FirebaseFirestore.DocumentData | undefined): Promise<void> {
  // A removed document is not a trip that changed: the phones tombstone, and
  // unsharing takes the mirror down on its own.
  if (!journey) return;
  const db = getFirestore();
  const ref = db.collection(SHARED).doc(journeyId);
  const own = db.doc(`users/${uid}/journeys/${journeyId}`);
  const deleted = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.get('owner_uid') !== uid) return false;
    // The trip as it is now, not as the event has it: events may arrive in
    // the wrong order, and the older one must not win.
    const current = (await tx.get(own)).data();
    if (!current) return false;
    if (current.deleted === true) return true;
    const next = mirrorOf(current);
    const fresh = snap.data() ?? {};
    const same = JSON.stringify([next.title, next.legs, next.travellers, next.deleted])
      === JSON.stringify([fresh.title, fresh.legs, fresh.travellers, fresh.deleted === true]);
    if (same) return false;
    tx.update(ref, next);
    return false;
  });
  // Whoever deleted the trip (a phone, the agent): its documents, passports
  // among them, go from the server with it, and so does the invite. The
  // friends' phones drop a trip that is no longer shared with them.
  if (deleted) await unshare(uid, { journeyId });
}

/** One accommodation plan as the friends see it in the mirror. */
function stayMirrorEntry(stopId: string, plan: FirebaseFirestore.DocumentData) {
  const { local_id: _l, synced_at: _s, updated_at, ...rest } = plan;
  return {
    ...rest,
    id: stopId,
    updated_at: updated_at instanceof Timestamp ? updated_at.toDate().toISOString() : new Date().toISOString(),
  };
}

/** One accommodation plan of the owner's, into the mirror of its trip. */
export async function refreshMirrorStay(uid: string, stopId: string, plan: FirebaseFirestore.DocumentData | undefined): Promise<void> {
  if (!plan) return;
  const journeyId = typeof plan.journey_id === 'string' ? plan.journey_id : '';
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(journeyId)) return;
  const db = getFirestore();
  const ref = db.collection(SHARED).doc(journeyId);
  const own = db.doc(`users/${uid}/accommodations/${stopId}`);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.get('owner_uid') !== uid) return;
    // As it is now: events arrive in any order, and an old one must not win.
    const now = (await tx.get(own)).data() ?? plan;
    const map = { ...((snap.get('accommodations') ?? {}) as Record<string, unknown>) };
    if (now.deleted === true) {
      if (!(stopId in map)) return;
      delete map[stopId];
    } else {
      const entry = stayMirrorEntry(stopId, now);
      if (JSON.stringify(map[stopId]) === JSON.stringify(entry)) return;
      map[stopId] = entry;
    }
    tx.update(ref, { accommodations: map });
  });
}

/** One activity of the owner's, into the mirror of its trip. */
export async function refreshMirrorActivity(uid: string, activityId: string, activity: FirebaseFirestore.DocumentData | undefined): Promise<void> {
  if (!activity) return;
  const journeyId = typeof activity.journey_id === 'string' ? activity.journey_id : '';
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(journeyId)) return;
  const db = getFirestore();
  const ref = db.collection(SHARED).doc(journeyId);
  const own = db.doc(`users/${uid}/activities/${activityId}`);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.get('owner_uid') !== uid) return;
    // As it is now: events arrive in any order, and an old one must not win.
    const now = (await tx.get(own)).data() ?? activity;
    const map = { ...((snap.get('activities') ?? {}) as Record<string, unknown>) };
    if (now.deleted === true) {
      if (!(activityId in map)) return;
      delete map[activityId];
    } else {
      const entry = activityMirrorEntry(activityId, now);
      if (JSON.stringify(map[activityId]) === JSON.stringify(entry)) return;
      map[activityId] = entry;
    }
    tx.update(ref, { activities: map });
  });
}

export const mirrorJourney = onDocumentWritten({ document: 'users/{uid}/journeys/{journeyId}', region: REGION }, (event) =>
  refreshMirror(event.params.uid, event.params.journeyId, event.data?.after.data()));

export const mirrorAccommodation = onDocumentWritten({ document: 'users/{uid}/accommodations/{stopId}', region: REGION }, (event) =>
  refreshMirrorStay(event.params.uid, event.params.stopId, event.data?.after.data()));

export const mirrorActivity = onDocumentWritten({ document: 'users/{uid}/activities/{activityId}', region: REGION }, (event) =>
  refreshMirrorActivity(event.params.uid, event.params.activityId, event.data?.after.data()));

/** One expense of the owner's, into the mirror of its trip. */
export async function refreshMirrorExpense(uid: string, expenseId: string, expense: FirebaseFirestore.DocumentData | undefined): Promise<void> {
  if (!expense) return;
  const journeyId = typeof expense.journey_id === 'string' ? expense.journey_id : '';
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(journeyId)) return;
  const db = getFirestore();
  const ref = db.collection(SHARED).doc(journeyId);
  const own = db.doc(`users/${uid}/expenses/${expenseId}`);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.get('owner_uid') !== uid) return;
    // As it is now: events arrive in any order, and an old one must not win.
    const now = (await tx.get(own)).data() ?? expense;
    const map = { ...((snap.get('expenses') ?? {}) as Record<string, unknown>) };
    if (now.deleted === true) {
      if (!(expenseId in map)) return;
      delete map[expenseId];
    } else {
      const entry = expenseMirrorEntry(expenseId, now);
      if (JSON.stringify(map[expenseId]) === JSON.stringify(entry)) return;
      map[expenseId] = entry;
    }
    tx.update(ref, { expenses: map });
  });
}

export const mirrorExpense = onDocumentWritten({ document: 'users/{uid}/expenses/{expenseId}', region: REGION }, (event) =>
  refreshMirrorExpense(event.params.uid, event.params.expenseId, event.data?.after.data()));

/** Owner: the trip is private again. Members' phones tombstone their copy. */
export async function unshare(uid: string, data: { journeyId?: unknown }) {
  const journeyId = cleanId(data.journeyId);
  const db = getFirestore();
  const ref = db.collection(SHARED).doc(journeyId);
  const shared = await ref.get();
  if (!shared.exists) return { ok: true };
  if (shared.get('owner_uid') !== uid) throw new HttpsError('permission-denied', 'Not your trip.');
  const code = shared.get('invite_code');
  if (typeof code === 'string') await db.collection(INVITES).doc(code).delete();
  // Trips shared before the claim existed get it now, while the owner is
  // still known: after this the mirror is gone.
  await db.collection(SHARED_OWNERS).doc(journeyId).set({ owner_uid: uid, created_at: Timestamp.now() }, { merge: true });
  const x = shared.data() as SharedDoc;
  for (const member of x.member_uids ?? []) await keepRow(journeyId, x, member);
  await purgeShared(journeyId, uid);
  logger.info('journey unshared', { uid, journeyId });
  return { ok: true };
}

/** Everything a user owns or belongs to, for account deletion. */
export async function forgetUser(uid: string): Promise<void> {
  const db = getFirestore();
  const owned = await db.collection(SHARED).where('owner_uid', '==', uid).get();
  for (const d of owned.docs) {
    const code = d.get('invite_code');
    if (typeof code === 'string') await db.collection(INVITES).doc(code).delete();
    await purgeShared(d.id, uid);
  }
  const claims = await db.collection(SHARED_OWNERS).where('owner_uid', '==', uid).get();
  for (const d of claims.docs) await d.ref.delete();
  const memberOf = await db.collection(SHARED).where('member_uids', 'array-contains', uid).get();
  for (const d of memberOf.docs) {
    await purgeUploads(d.id, uid);
    const members = { ...(d.get('members') ?? {}) };
    delete members[uid];
    await d.ref.update({ member_uids: (d.get('member_uids') as string[]).filter((m) => m !== uid), members });
    await changeOwnTravellers(String(d.get('owner_uid')), d.id, (t) => withoutMember(t, uid));
  }
}

/**
 * Someone changed their name or face: every shared trip shows the new one.
 * As a member, their entry in the member list and their traveller row,
 * in the mirror the others follow and in the owner's trip. As an owner, the
 * name and face the invite shows. Only what changed is written, so the
 * name someone gave when joining stays until they change it.
 */
export async function spreadProfile(uid: string, before: FirebaseFirestore.DocumentData | undefined, after: FirebaseFirestore.DocumentData | undefined): Promise<void> {
  if (!after) return;
  const name = cleanName(after.displayName, '');
  const avatar = cleanAvatar(after.avatar);
  const nameChanged = !!name && name !== cleanName(before?.displayName, '');
  const avatarChanged = avatar !== cleanAvatar(before?.avatar);
  if (!nameChanged && !avatarChanged) return;
  const db = getFirestore();
  // Their row on a trip; a name the owner gave them stays.
  const renew = (t: any) => (t?.uid === uid
    ? { ...t, ...(nameChanged && t.renamed !== true && { name }), ...(avatarChanged && { avatar: avatar ?? null }) }
    : t);

  const memberOf = await db.collection(SHARED).where('member_uids', 'array-contains', uid).get();
  for (const d of memberOf.docs) {
    await db.runTransaction(async (tx) => {
      const fresh = (await tx.get(d.ref)).data() as SharedDoc | undefined;
      const me = fresh?.members?.[uid];
      if (!fresh || !me) return;
      const members = { ...fresh.members };
      const entry: SharedDoc['members'][string] = { ...me };
      if (nameChanged) entry.name = name;
      if (avatarChanged) {
        if (avatar) entry.avatar = avatar;
        else delete entry.avatar;
      }
      members[uid] = entry;
      const travellers = (fresh.travellers ?? []).map(renew);
      tx.update(d.ref, { members, travellers });
    });
    // The owner's trip too, or the next copy into the mirror would bring the old name back.
    await changeOwnTravellers(String(d.get('owner_uid')), d.id, (list) => (list.some((t) => t?.uid === uid)
      ? list.map(renew)
      : list));
  }

  const owned = await db.collection(SHARED).where('owner_uid', '==', uid).get();
  for (const d of owned.docs) {
    await d.ref.update({
      ...(nameChanged && { owner_name: name }),
      // Empty: back to the default face (ownerAvatar).
      ...(avatarChanged && { owner_avatar: avatar ?? '' }),
    });
  }
  logger.info('profile spread to shared trips', { uid, member: memberOf.size, owner: owned.size });
}

export const sharedProfiles = onDocumentWritten({ document: 'users/{uid}', region: REGION }, (event) =>
  spreadProfile(event.params.uid, event.data?.before.data(), event.data?.after.data()));

const opts = { region: REGION };
export const shareJourney = onCall(opts, (request) => share(requireUid(request), request.data ?? {}));
export const previewInvite = onCall(opts, (request) => preview(requireUid(request), request.data ?? {}));
export const joinJourney = onCall(opts, (request) => join(requireUid(request), request.data ?? {}));
export const leaveJourney = onCall(opts, (request) => leave(requireUid(request), request.data ?? {}));
export const removeJourneyMember = onCall(opts, (request) => removeMember(requireUid(request), request.data ?? {}));
export const unshareJourney = onCall(opts, (request) => unshare(requireUid(request), request.data ?? {}));
export const setJourneyMemberCanEdit = onCall(opts, (request) => setMemberCanEdit(requireUid(request), request.data ?? {}));
export const updateSharedJourney = onCall(opts, (request) => updateShared(requireUid(request), request.data ?? {}));
export const updateSharedAccommodation = onCall(opts, (request) => updateSharedStay(requireUid(request), request.data ?? {}));
export const updateSharedActivity = onCall(opts, (request) => updateSharedActivityFor(requireUid(request), request.data ?? {}));
export const updateSharedExpense = onCall(opts, (request) => updateSharedExpenseFor(requireUid(request), request.data ?? {}));

// ─── The page ────────────────────────────────────────────────────────────────

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function flag(code: string): string {
  if (!/^[A-Za-z]{2}$/.test(code)) return '';
  return String.fromCodePoint(...code.toUpperCase().split('').map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

function humanDate(ymd: string, german: boolean): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(german ? 'de-DE' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/**
 * The same cartoon face the app draws for this account, from the same
 * hashed seed (see lib/avatarSeed.ts). The account id itself never reaches
 * this page or the avatar service.
 */
const AVATAR_URL = (seed: string) =>
  `https://api.dicebear.com/10.x/thumbs/svg?seed=${encodeURIComponent(seed)}&animationVariant=medium&${AVATAR_PARAMS}`;
/** The app's colours for the faces; keep in step with AVATAR_PARAMS in lib/avatars.ts. */
const AVATAR_PARAMS =
  'backgroundColor=4dc1ff,8ad3ff,2fa8e8&shapeColor=ffffff,f2faff&eyesColor=0b2541&mouthColor=0b2541';

/** The owner's face: the one they picked, or the default drawn from their id. */
function ownerAvatar(x: { owner_uid: string; owner_avatar?: unknown }): string {
  return typeof x.owner_avatar === 'string' && x.owner_avatar ? x.owner_avatar : avatarSeed(x.owner_uid);
}

const PAGE_TEXT = {
  en: {
    invites: (name: string) => `${name} invites you along`,
    openToJoin: 'Open in Nomadu to come with.',
    stops: (n: number) => `${n} ${n === 1 ? 'stop' : 'stops'}`,
    open: 'Open in Nomadu',
    get: 'Get Nomadu',
    code: 'Invite code',
    unknown: 'Not a Nomadu invite.',
    invalid: 'This invite is no longer valid.',
    failed: 'Something went wrong.',
  },
  de: {
    invites: (name: string) => `${name} lädt dich ein mitzukommen`,
    openToJoin: 'Öffne die Reise in Nomadu und komm mit.',
    stops: (n: number) => `${n} ${n === 1 ? 'Stopp' : 'Stopps'}`,
    open: 'In Nomadu öffnen',
    get: 'Nomadu holen',
    code: 'Einladungscode',
    unknown: 'Das ist keine Einladung von Nomadu.',
    invalid: 'Diese Einladung ist nicht mehr gültig.',
    failed: 'Da ist etwas schiefgelaufen.',
  },
};

/** The trip as a page: what the link shows to someone without the app. */
export function sharePageHtml(code: string, x: SharedDoc, german = false): string {
  const text = PAGE_TEXT[german ? 'de' : 'en'];
  const legs = x.legs ?? [];
  const span = legs.length ? `${humanDate(legs[0].start_date, german)} – ${humanDate(legs[legs.length - 1].end_date, german)}` : '';
  const stops = legs
    .map((l: any) => `<li><span class="flag">${flag(String(l.country_code ?? ''))}</span><span class="city">${escape(String(l.city ?? ''))}</span><span class="dates">${escape(humanDate(String(l.start_date), german))} – ${escape(humanDate(String(l.end_date), german))}</span></li>`)
    .join('');
  return `<!doctype html>
<html lang="${german ? 'de' : 'en'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(x.title)} · Nomadu</title>
<meta property="og:title" content="${escape(x.title)}">
<meta property="og:description" content="${escape(text.invites(x.owner_name))}${span ? `, ${escape(span)}` : ''}. ${text.openToJoin}">
<style>
  :root { color-scheme: light; }
  body { margin: 0; background: #F8F9FA; color: #000; font: 17px/1.45 -apple-system, BlinkMacSystemFont, "SF Pro Text", Helvetica, Arial, sans-serif; }
  main { max-width: 440px; margin: 0 auto; padding: 48px 20px 64px; }
  .who { color: #6B7280; font-size: 15px; margin: 0 0 6px; }
  .from { display: flex; align-items: center; gap: 14px; margin-bottom: 4px; }
  .from img { width: 56px; height: 56px; border-radius: 28px; background: #F0F2F5; }
  .from .who { margin: 0 0 2px; }
  h1 { font-size: 30px; letter-spacing: -0.5px; margin: 0 0 4px; }
  .span { color: #6B7280; margin: 0 0 28px; font-variant-numeric: tabular-nums; }
  ul { list-style: none; padding: 0; margin: 0 0 32px; background: #fff; border: 1px solid #E5E7EB; border-radius: 18px; overflow: hidden; }
  li { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border-top: 1px solid #E5E7EB; }
  li:first-child { border-top: 0; }
  .flag { font-size: 22px; width: 28px; }
  .city { flex: 1; font-weight: 600; }
  .dates { color: #6B7280; font-size: 14px; font-variant-numeric: tabular-nums; }
  a.button { display: block; text-align: center; padding: 15px; border-radius: 14px; text-decoration: none; font-weight: 600; margin-bottom: 10px; }
  a.primary { background: #000; color: #fff; }
  a.secondary { background: #F0F2F5; color: #000; }
  .code { text-align: center; color: #9CA3AF; font-size: 13px; margin-top: 24px; }
</style>
</head>
<body>
<main>
  <div class="from">
    <img src="${AVATAR_URL(ownerAvatar(x))}" alt="" width="56" height="56">
    <div>
      <p class="who">${escape(text.invites(x.owner_name))}</p>
      <h1>${escape(x.title)}</h1>
    </div>
  </div>
  <p class="span">${escape(span)}${legs.length ? ` · ${text.stops(legs.length)}` : ''}</p>
  <ul>${stops}</ul>
  <a class="button primary" href="${APP_SCHEME}://join/${escape(code)}">${text.open}</a>
  <a class="button secondary" href="${STORE_URL}">${text.get}</a>
  <p class="code">${text.code} ${escape(code)}</p>
</main>
</body>
</html>`;
}

export const sharePage = onRequest({ region: REGION, memory: '256MiB' }, async (req, res) => {
  const code = req.path.replace(/^\/+|\/+$/g, '');
  const german = req.acceptsLanguages('en', 'de') === 'de';
  const text = PAGE_TEXT[german ? 'de' : 'en'];
  res.set('Cache-Control', 'no-store');
  if (!CODE.test(code)) {
    res.status(404).set('Content-Type', 'text/plain; charset=utf-8').send(text.unknown);
    return;
  }
  try {
    const { shared } = await loadInvite(code);
    res.status(200).set('Content-Type', 'text/html; charset=utf-8').send(sharePageHtml(code, shared.data() as SharedDoc, german));
  } catch (err) {
    if (err instanceof HttpsError) {
      res.status(404).set('Content-Type', 'text/plain; charset=utf-8').send(text.invalid);
      return;
    }
    logger.error('share page failed', { code, err: String(err) });
    res.status(500).set('Content-Type', 'text/plain; charset=utf-8').send(text.failed);
  }
});
