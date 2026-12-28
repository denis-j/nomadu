import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { GUIDES, guideDays } from '../../constants/guides';
import { withMember } from '../../lib/members';
import { addJourneyDocument, deleteJourneyTraveller, getAllJourneysForSync, getJourneyDocuments, getJourneyTravellers, insertJourney, insertJourneyLeg, getJourneyWithLegs, renameJourneyTraveller, setJourneyShareCode, syncJourneyMembers, upsertJourneyFromCloud, wipeLocalDatabase } from '../../lib/database';
import { onLocalChange } from '../../lib/syncTrigger';
import { translations } from '../../lib/i18n/translations';

beforeEach(() => wipeLocalDatabase());

describe('guides', () => {
  const ymd = (offset: number) => new Date(Date.UTC(2027, 0, offset)).toISOString().slice(0, 10);

  test('the trip a guide makes is as long as the guide says', async () => {
    for (const guide of GUIDES) {
      const id = await insertJourney(guide.country);
      for (const l of guide.legs) {
        await insertJourneyLeg(id, l.city, l.country, l.countryCode, ymd(l.startOffset), ymd(l.endOffset), l.transport, null, l.latitude, l.longitude);
      }
      const legs = (await getJourneyWithLegs(id))!.legs;
      assert.deepEqual(legs.map((l) => [l.start_date, l.end_date]), guide.legs.map((l) => [ymd(l.startOffset), ymd(l.endOffset)]), guide.id);
      assert.equal(legs[legs.length - 1].end_date, ymd(guideDays(guide)), guide.id);
    }
  });

  test('every text of a guide is there in both languages', () => {
    for (const key of GUIDES.flatMap((g) => [g.tagline, ...g.tips])) {
      const name = key.replace('guide.', '');
      for (const lang of ['en', 'de'] as const) {
        assert.ok((translations[lang].guide as Record<string, string>)[name], `${lang} ${key}`);
      }
    }
  });
});

describe('a trip on the phone', () => {
  test('one just made is on its way to the cloud, stops or not', async () => {
    let told = 0;
    const stop = onLocalChange(() => { told++; });
    await insertJourney('Vietnam');
    stop();
    assert.equal(told, 1);
  });

  test('a friend renamed by the owner keeps that name, here and in the cloud', async () => {
    const id = await insertJourney('Vietnam');
    const [{ sync_id }] = await getAllJourneysForSync();
    await syncJourneyMembers(sync_id, [{ uid: 'anna', name: 'Anna', avatar: null }], 'me');
    const anna = async () => (await getJourneyTravellers(id)).find((t) => t.uid === 'anna')!;
    const synced = async () => (await getAllJourneysForSync())[0].travellers.find((t) => t.uid === 'anna')!;
    assert.equal('renamed' in (await synced()), false, 'nothing new for a friend nobody renamed');

    await renameJourneyTraveller((await anna()).id, 'Schwesterherz');
    await syncJourneyMembers(sync_id, [{ uid: 'anna', name: 'Anna B', avatar: 'face' }], 'me');
    assert.equal((await anna()).name, 'Schwesterherz');
    assert.equal((await anna()).avatar, 'face');
    assert.equal((await synced()).renamed, true);
    assert.equal(withMember([await synced()], sync_id, { uid: 'anna', name: 'Anna B' })[0].name, 'Schwesterherz');
  });

  describe('a document for one friend', () => {
    const ANNA = { uid: 'anna', name: 'Anna', avatar: null };
    const BEN = { uid: 'ben', name: 'Ben', avatar: null };
    /** A shared trip with Anna on it and a ticket only for her. */
    async function trip() {
      const id = await insertJourney('Vietnam');
      const [{ sync_id }] = await getAllJourneysForSync();
      await setJourneyShareCode(id, 'CODE');
      await syncJourneyMembers(sync_id, [ANNA], 'me');
      const anna = async () => (await getJourneyTravellers(id)).find((t) => t.uid === 'anna');
      await addJourneyDocument({ journey_id: id, traveller_id: (await anna())!.id, kind: 'ticket', title: 'Ticket', file_name: 'a.pdf', mime: null, uploader_uid: 'me' });
      return { id, sync_id, anna, ticket: async () => (await getJourneyDocuments(id))[0] };
    }

    test('is not for everyone after sharing stopped and only somebody else joined again', async () => {
      const { id, sync_id, anna, ticket } = await trip();
      await setJourneyShareCode(id, null);
      await setJourneyShareCode(id, 'NEW');
      await syncJourneyMembers(sync_id, [], 'me');
      await syncJourneyMembers(sync_id, [BEN], 'me');
      assert.equal(await anna(), undefined);
      assert.deepEqual([(await ticket()).traveller_id, (await ticket()).former_traveller], [null, 'anna']);
      // Back, under another name: hers again.
      await syncJourneyMembers(sync_id, [BEN, { ...ANNA, name: 'Anna B' }], 'me');
      assert.deepEqual([(await ticket()).traveller_id, (await ticket()).former_traveller], [(await anna())!.id, null]);
    });

    test('nor after she was removed by hand, or by another phone', async () => {
      const { id, sync_id, anna, ticket } = await trip();
      await deleteJourneyTraveller((await anna())!.id);
      assert.equal((await ticket()).former_traveller, 'anna');
      await syncJourneyMembers(sync_id, [ANNA], 'me');
      assert.equal((await ticket()).traveller_id, (await anna())!.id);
      const [{ travellers }] = await getAllJourneysForSync();
      const pull = (list: typeof travellers, day: string) => upsertJourneyFromCloud({ sync_id, title: 'Vietnam', deleted: false, updated_at: `2099-01-${day} 10:00:00`, legs: [], travellers: list });
      await pull(travellers.filter((t) => t.uid !== 'anna'), '01');
      assert.deepEqual([(await ticket()).traveller_id, (await ticket()).former_traveller], [null, 'anna']);
      await pull(travellers, '02');
      assert.equal((await ticket()).traveller_id, (await anna())!.id);
      assert.equal((await getJourneyDocuments(id)).length, 1);
    });

    test('one for everyone stays for everyone', async () => {
      const { id, sync_id } = await trip();
      await addJourneyDocument({ journey_id: id, traveller_id: null, kind: 'other', title: 'Map', file_name: 'b.pdf', mime: null });
      await syncJourneyMembers(sync_id, [], 'me');
      const map = (await getJourneyDocuments(id)).find((d) => d.title === 'Map')!;
      assert.deepEqual([map.traveller_id, map.former_traveller], [null, null]);
    });
  });
});
