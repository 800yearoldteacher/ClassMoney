import { describe, expect, it } from 'vitest';
import { seatRent } from '../domain/seats';
import { AuctionRepo, minNextBid } from './auctionRepo';
import { LocalStore } from './localStore';
import { SeatRepo } from './moduleRepos';
import { ClassRepo } from './repo';
import { STARTER_TEMPLATE } from './template';
import type { AuctionDoc, LedgerEntry, SeatMapDoc, TreasurySummary } from './types';

function memStore() {
  const m = new Map<string, string>();
  return new LocalStore({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }, 'test');
}

async function setup() {
  const store = memStore();
  const classId = await ClassRepo.createClass(store, 't', STARTER_TEMPLATE, '1234', '2026-12-10');
  const repo = new ClassRepo(store, classId);
  const seats = new SeatRepo(repo);
  await seats.saveLayout({
    width: 20,
    height: 14,
    teacherDesk: 'top',
    landmarks: {},
    seats: {
      a: { x: 1, y: 3, no: 1, owner: null, tenant: 5, manualRent: null, prefCount: 0 },
      b: { x: 5, y: 3, no: 2, owner: 7, tenant: null, manualRent: null, prefCount: 0 },
    },
  });
  return { store, repo, seats, au: new AuctionRepo(repo) };
}

const treasury = async (repo: ClassRepo) => (await repo.store.get<TreasurySummary>(repo.path('treasury', 'summary')))!;

describe('자리 경매', () => {
  it('사기 경매: 부르기 규칙, 낙찰 → 주인·나라 금고, 되돌리기', async () => {
    const { store, repo, seats, au } = await setup();
    await expect(au.open('b', 'buy', 100, 10, 'teacher')).rejects.toThrow(/나라 소유/);
    const id = await au.open('a', 'buy', 100, 10, 'teacher');
    await expect(au.open('a', 'lease', 100, 10, 'teacher')).rejects.toThrow(/이미/);
    await expect(au.bid(id, 3, 95, 'teacher')).rejects.toThrow(/100/);
    await au.bid(id, 3, 100, 'teacher');
    await expect(au.bid(id, 3, 120, 'teacher')).rejects.toThrow(/이미 가장/);
    await expect(au.bid(id, 4, 105, 'teacher')).rejects.toThrow(/110/);
    await au.bid(id, 4, 150, 'teacher');
    await au.bid(id, 6, 200, 'teacher');
    await au.undoBid(id);
    let a = (await store.get<AuctionDoc>(au.path(id)))!;
    expect(minNextBid(a)).toBe(160);
    a = await au.close(id, 'teacher');
    expect(a).toMatchObject({ status: 'closed', winner: 4, price: 150 });
    let map = (await store.get<SeatMapDoc>(seats.mapPath))!;
    expect(map.seats.a).toMatchObject({ owner: 4, tenant: 5 });
    expect((await treasury(repo)).income).toBe(150);
    expect((await store.list<LedgerEntry>(repo.path('ledger'))).find((e) => e.type === 'auction')).toMatchObject({ from: 'slot:4', amount: 150 });
    await au.undoClose(id, 'teacher');
    map = (await store.get<SeatMapDoc>(seats.mapPath))!;
    expect(map.seats.a.owner).toBeNull();
    expect((await treasury(repo)).income).toBe(0);
    expect((await store.get<AuctionDoc>(au.path(id)))!.status).toBe('open');
    await au.cancel(id);
  });

  it('빌리기 경매: 세입자와 임대료가 낙찰가로, 세입자가 바뀌면 경매 임대료는 끝', async () => {
    const { store, seats, au } = await setup();
    const id = await au.open('a', 'lease', 30, 5, 'teacher');
    await au.bid(id, 9, 45, 'slot:2');
    await au.close(id, 'slot:2');
    let map = (await store.get<SeatMapDoc>(seats.mapPath))!;
    expect(map.seats.a).toMatchObject({ tenant: 9, auctionRent: 45 });
    expect(seatRent(map.seats.a, map, 5, 'half_up')).toBe(45);
    await seats.updateSeat('a', { tenant: 3 });
    map = (await store.get<SeatMapDoc>(seats.mapPath))!;
    expect(map.seats.a.auctionRent).toBeNull();
    await expect(au.undoClose(id, 'teacher')).rejects.toThrow(/바뀌어/);
    // 부른 친구가 없으면 유찰
    const id2 = await au.open('a', 'lease', 30, 5, 'teacher');
    expect((await au.close(id2, 'teacher')).winner).toBeNull();
  });
});
