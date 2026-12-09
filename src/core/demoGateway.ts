import * as Crypto from 'expo-crypto';

import { AppException } from './errors';
import {
  Campaign,
  RumbleRoundRow,
  RumbleTableFilter,
  RumbleTablePage,
  RumbleTableRow,
  RumbleView,
  parseCampaign,
  parseRumble,
  AppNotification,
  AppSettings,
  AuthSession,
  Bank,
  BankAccount,
  Challenge,
  FplTeam,
  LedgerEntry,
  QrLogin,
  QrPoll,
  UserProfile,
  WebLink,
  Withdrawal,
  bankSummary,
} from '@/domain/models';
import { CreatePoolCommand, Pool, PoolTerms, PoolView, hasJoined, isFinished, parsePool } from '@/domain/pool';
import { AppGateway } from './gateway';

const uuid = () => Crypto.randomUUID();
const wait = () => new Promise((r) => setTimeout(r, 350));
const inDays = (d: number, h = 0) => new Date(Date.now() + (d * 24 + h) * 3600_000).toISOString();
const ago = (h: number) => new Date(Date.now() - h * 3600_000);

const banks: Bank[] = [
  { name: 'Access Bank', code: '044' },
  { name: 'Guaranty Trust Bank', code: '058' },
  { name: 'Kuda Bank', code: '50211' },
  { name: 'Zenith Bank', code: '057' },
];

/** The Royal Rumble as the API seeds it (migration 000016). */
const demoCampaigns: Campaign[] = [
  parseCampaign({
    id: 'c-rumble',
    slug: 'royal-rumble',
    badge: 'Season challenge',
    title: 'Royal Rumble',
    tagline: 'One pool. 38 gameweeks. The lowest score drops out until one manager is left standing.',
    body:
      "The Royal Rumble is FPLboardman's season-long elimination game. Every manager enters before the season starts, and each gameweek the lowest-scoring manager is eliminated.\n\nSurvive the drop week after week and be the last manager standing at Gameweek 38.",
    rules: [
      'Weekly elimination until there is a last manager standing at Gameweek 38.',
      'Everyone must be in the pool before entries close (the deadline is on the Royal Rumble page).',
      "Hits don't count: make as many transfers as you want.",
      'Tie-breakers: captain points, then goals scored by your team, then overall rank. The lower manager drops.',
    ],
    highlights: [
      { label: 'Format', value: 'Elimination' },
      { label: 'Runs', value: 'GW1 – GW38' },
      { label: 'Transfers', value: 'No hits' },
    ],
    theme: 'rumble',
    cta_label: 'Enter the Rumble',
    cta_kind: 'route',
    cta_target: '/rumble',
    placements: ['home', 'pools'],
    countdown_to: inDays(9, 5),
    countdown_label: 'Entries close in',
  }),
];

// ---------------------------------------------------------------- royal rumble
const DEMO_RUMBLE_ID = 'demo-rumble';
const demoNames = [
  'Olawale Mosuro', 'Chuks Paul', 'Amaka Eze', 'Tobi Adeyemi', 'Ifeoma Obi', 'Seyi Lawal', 'Dean Miles', 'Kunle Bello',
  'Ngozi Okafor', 'Femi Alade', 'Zainab Musa', 'Emeka Nwosu', 'Bisi Ajayi', 'Yusuf Garba', 'Ada Uche', 'Tunde Bakare',
  'Halima Sani', 'Gbenga Ola', 'Chioma Ibe', 'Dapo Adeleke', 'Kemi Shola', 'Uche Okoro', 'Lola Fashola', 'Segun Ige',
];
const teamOf = (n: string) => `${n.split(' ')[0]}'s XI`;
/** Web demo only: add ?rumble=live to the address to see a Royal Rumble in play. */
const rumbleInPlay = () => {
  if (typeof window === 'undefined' || typeof window.location?.search !== 'string') return false;
  try {
    if (window.location.search.includes('rumble=live')) window.sessionStorage?.setItem('demo-rumble-live', '1');
    return window.sessionStorage?.getItem('demo-rumble-live') === '1';
  } catch {
    return window.location.search.includes('rumble=live');
  }
};
// Read once at start-up, before sign-in redirects drop the query.
rumbleInPlay();

type DemoManager = { id: string; name: string; team: string; out: number | null; points: Record<number, number> };
const firsts = ['Olawale', 'Chuks', 'Amaka', 'Tobi', 'Ifeoma', 'Seyi', 'Kunle', 'Ngozi', 'Femi', 'Zainab', 'Emeka', 'Bisi', 'Yusuf', 'Ada', 'Tunde', 'Halima', 'Gbenga', 'Chioma', 'Dapo', 'Kemi', 'Uche', 'Lola', 'Segun', 'Funke', 'Ibrahim', 'Nneka', 'Wale', 'Aisha', 'Obinna', 'Temi'];
const lasts = ['Mosuro', 'Paul', 'Eze', 'Adeyemi', 'Obi', 'Lawal', 'Bello', 'Okafor', 'Alade', 'Musa', 'Nwosu', 'Ajayi', 'Garba', 'Uche', 'Bakare', 'Sani', 'Ola', 'Ibe', 'Adeleke', 'Shola', 'Okoro', 'Fashola', 'Ige', 'Akande', 'Danjuma', 'Okeke', 'Balogun', 'Yusuf', 'Chukwu', 'Ogun'];
const DEMO_ROUNDS = [12, 13, 14, 15];
const LIVE_GW = 15;
const hash = (n: number) => {
  let x = (n ^ 61) ^ (n >>> 16);
  x = (x + (x << 3)) | 0;
  x ^= x >>> 4;
  x = Math.imul(x, 0x27d4eb2d);
  return Math.abs(x ^ (x >>> 15));
};
let demoField: DemoManager[] | null = null;
/** 2,437 managers who entered at GW12; 91 drop each gameweek (the automatic rate). */
function demoManagers(): DemoManager[] {
  if (demoField) return demoField;
  const people: DemoManager[] = [];
  for (let i = 0; i < 2437; i++) {
    const name = i === 6 ? 'Demo Manager' : `${firsts[i % firsts.length]} ${lasts[Math.floor(i / firsts.length) % lasts.length]}${i >= 900 ? ` ${Math.floor(i / 900) + 1}` : ''}`;
    const points: Record<number, number> = {};
    for (const gw of DEMO_ROUNDS) points[gw] = i === 6 ? 78 + gw : 18 + (hash(i * 97 + gw) % 80);
    people.push({ id: `demo-${i}`, name, team: i === 6 ? 'Demo XI' : `${name.split(' ')[0]}'s XI`, out: null, points });
  }
  // Eliminate the bottom 91 of each final gameweek.
  for (const gw of [12, 13, 14]) {
    const standing = people.filter((p) => p.out == null).sort((a, b) => a.points[gw] - b.points[gw] || a.id.localeCompare(b.id));
    standing.slice(0, 91).forEach((p) => (p.out = gw));
  }
  demoField = people;
  return people;
}
function demoOrder(people: DemoManager[]): DemoManager[] {
  return [...people].sort((a, b) => {
    if ((a.out == null) !== (b.out == null)) return a.out == null ? -1 : 1;
    if (a.out != null && b.out != null && a.out !== b.out) return b.out - a.out;
    const gw = a.out ?? LIVE_GW;
    return b.points[gw] - a.points[gw] || a.id.localeCompare(b.id);
  });
}
const demoDeadline = (gw: number) => new Date(inDays((gw - LIVE_GW) * 7 - 3));

function demoRumble(joined: boolean): RumbleView {
  if (!rumbleInPlay()) {
    const entrants = 86 + (joined ? 1 : 0);
    const rumble = parseRumble({
      pool_id: DEMO_RUMBLE_ID, campaign_slug: 'royal-rumble', name: 'Royal Rumble', stake_cents: 0, status: 'open', fixed_prize_cents: 10000000, house_cut_bps: 0,
      entry_gameweek: 21, entry_deadline: inDays(9, 5), start_gameweek: 21, end_gameweek: 38, eliminations_per_gameweek: 0,
      processed_gameweek: null, current_gameweek: 14, entrants, alive: entrants, prize_pool_cents: 10000000, rounds: [],
    });
    return { rumble, me: { joined, status: joined ? 'alive' : 'none', position: 0, eliminatedGameweek: null, payoutCents: 0 }, leaders: [] };
  }
  const ordered = demoOrder(demoManagers());
  const alive = ordered.filter((p) => p.out == null).length;
  const rumble = parseRumble({
    pool_id: DEMO_RUMBLE_ID, campaign_slug: 'royal-rumble', name: 'Royal Rumble', stake_cents: 0, status: 'locked', fixed_prize_cents: 10000000, house_cut_bps: 0,
    entry_gameweek: 12, entry_deadline: inDays(-21), start_gameweek: 12, end_gameweek: 38, eliminations_per_gameweek: 0,
    processed_gameweek: 14, current_gameweek: 15, entrants: ordered.length, alive, prize_pool_cents: 10000000,
    rounds: [
      { gameweek: 15, final: false, eliminated: 91, players: alive },
      { gameweek: 14, final: true, eliminated: 91, players: alive + 91 },
      { gameweek: 13, final: true, eliminated: 91, players: alive + 182 },
      { gameweek: 12, final: true, eliminated: 91, players: alive + 273 },
    ],
  });
  const mine = ordered.findIndex((p) => p.name === 'Demo Manager');
  const leaders = demoTable({ page: 1 }).items.slice(0, 3);
  return { rumble, me: { joined: true, status: 'alive', position: mine + 1, eliminatedGameweek: null, payoutCents: 0 }, leaders };
}

function demoTable(f: RumbleTableFilter): RumbleTablePage {
  const empty = (note = ''): RumbleTablePage => ({ items: [], total: 0, page: 1, pages: 0, fromGameweek: null, toGameweek: null, note });
  if (!rumbleInPlay()) {
    const names = demoNames.slice(0, 12);
    if (f.fromGameweek || f.fromDate) return empty('The table starts once eliminations begin.');
    const rows = names
      .filter((n) => !f.q || n.toLowerCase().includes(f.q.toLowerCase()))
      .filter(() => f.status !== 'eliminated')
      .map((n, i): RumbleTableRow => ({
        position: 0, overallPosition: 0, userId: n, displayName: n, teamName: teamOf(n), status: 'alive', eliminatedGameweek: null,
        lastPoints: null, lastGameweek: null, points: null, played: 0, captainPoints: null, inDanger: false, payoutCents: 0, isMe: false,
      }));
    return { items: rows, total: rows.length, page: 1, pages: rows.length ? 1 : 0, fromGameweek: null, toGameweek: null, note: '' };
  }
  let from = f.fromGameweek ?? 0;
  let to = f.toGameweek ?? from;
  if (!from && f.fromDate) {
    const start = new Date(`${f.fromDate}T00:00:00`);
    const end = new Date(`${f.toDate ?? f.fromDate}T23:59:59`);
    const gws = Array.from({ length: 38 }, (_, k) => k + 1).filter((gw) => demoDeadline(gw) >= start && demoDeadline(gw) <= end);
    if (gws.length === 0) return empty('No gameweek deadline falls in that period.');
    from = gws[0];
    to = gws[gws.length - 1];
  }
  const ranged = from > 0;
  const single = ranged && from === to;
  const ordered = demoOrder(demoManagers());
  const overall = new Map(ordered.map((p, i) => [p.id, i + 1]));
  const playedIn = (p: DemoManager, gw: number) => DEMO_ROUNDS.includes(gw) && (p.out == null || p.out >= gw);
  let rows = ordered.filter((p) => {
    if (f.q && !`${p.name} ${p.team}`.toLowerCase().includes(f.q.toLowerCase())) return false;
    if (f.status === 'alive' && p.out != null) return false;
    if (f.status === 'eliminated' && p.out == null) return false;
    if (ranged) {
      for (let gw = from; gw <= to; gw++) if (playedIn(p, gw)) return true;
      return false;
    }
    return true;
  });
  let dropLine = 0;
  if (single) {
    const field = ordered.filter((p) => playedIn(p, from));
    field.sort((a, b) => b.points[from] - a.points[from] || a.id.localeCompare(b.id));
    const place = new Map(field.map((p, i) => [p.id, i + 1]));
    dropLine = field.length - 91;
    rows = [...rows].sort((a, b) => (place.get(a.id) ?? 0) - (place.get(b.id) ?? 0));
    rows = rows.map((p) => ({ ...p, place: place.get(p.id) }) as DemoManager & { place?: number });
  }
  const total = rows.length;
  const pages = Math.ceil(total / 20);
  const page = Math.max(1, f.page);
  const items = rows.slice((page - 1) * 20, page * 20).map((p): RumbleTableRow => {
    const place = (p as DemoManager & { place?: number }).place;
    let points: number | null = null;
    let played = 0;
    if (ranged) {
      points = 0;
      for (let gw = from; gw <= to; gw++) if (playedIn(p, gw)) {
        points += p.points[gw];
        played++;
      }
    }
    const last = p.out ?? LIVE_GW;
    return {
      position: single && place ? place : overall.get(p.id) ?? 0,
      overallPosition: overall.get(p.id) ?? 0,
      userId: p.id,
      displayName: p.name,
      teamName: p.team,
      status: p.out == null ? 'alive' : 'eliminated',
      eliminatedGameweek: p.out,
      lastPoints: p.points[last],
      lastGameweek: last,
      points,
      played,
      captainPoints: single ? (hash(Number(p.id.slice(5)) + from) % 24) + 2 : null,
      inDanger: single && from === LIVE_GW && (place ?? 0) > dropLine,
      payoutCents: 0,
      isMe: p.name === 'Demo Manager',
    };
  });
  return { items, total, page, pages, fromGameweek: ranged ? from : null, toGameweek: ranged ? to : null, note: '' };
}

function demoRound(gameweek: number): RumbleRoundRow[] {
  return demoTable({ page: 1, fromGameweek: gameweek, toGameweek: gameweek }).items.map((r) => ({
    position: r.position, userId: r.userId, displayName: r.displayName, teamName: r.teamName, points: r.points ?? 0,
    captainPoints: r.captainPoints ?? 0, goals: 0, overallRank: 0, eliminated: r.inDanger, final: gameweek < LIVE_GW,
  }));
}

const pool = (j: Record<string, unknown>) =>
  parsePool({ prize_pool_cents: 0, member_count: 0, status: 'open', deadline: inDays(3, 18), ...j });

/** In-memory data for USE_DEMO_DATA builds (a port of the Flutter DemoGateway). */
export class DemoGateway implements AppGateway {
  private session: AuthSession | null = null;
  private team: FplTeam | null = null;
  private balance = 106700000;
  private ledger: LedgerEntry[] = [
    { id: 'l1', kind: 'top_up', description: 'Top up', amountCents: 200000, createdAt: ago(24), meta: {} },
    { id: 'l2', kind: 'pool_stake', description: 'Stake · GW2 pool', amountCents: -100000, createdAt: ago(5), meta: {} },
    { id: 'l3', kind: 'top_up', description: 'Top up', amountCents: 200000, createdAt: ago(72), meta: {} },
  ];
  private poolItems: Pool[] = [
    pool({ id: 'auto-1000', name: 'GW2 Auto Pool - Starter', gameweek: 2, stake_cents: 100000, prize_pool_cents: 285000, member_count: 3, max_members: 10000, pool_kind: 'auto', auto_series_no: 1, membership_status: 'active' }),
    pool({ id: 'auto-2000', name: 'GW2 Auto Pool - Novice', gameweek: 2, stake_cents: 200000, prize_pool_cents: 380000, member_count: 2, max_members: 10000, pool_kind: 'auto', auto_series_no: 1 }),
    pool({ id: 'auto-5000', name: 'GW2 Auto Pool - Expert', gameweek: 2, stake_cents: 500000, max_members: 10000, pool_kind: 'auto', auto_series_no: 1 }),
    pool({ id: 'pool-3', name: 'Chris pool', gameweek: 2, stake_cents: 100000, status: 'draft', rules: 'Highest score in the gameweek wins.', approval_required: true }),
  ];
  private bank: BankAccount | null = null;
  private withdrawalItems: Withdrawal[] = [];
  private challengeItems: Challenge[] = [];
  private notificationItems: AppNotification[] = [];
  private links: WebLink[] = [];

  private user(email: string, name = 'Dean Miles'): UserProfile {
    return { id: 'demo-user', fullName: name, email, phone: '', status: 'active', role: 'user', emailVerified: false, fplEntryId: 1234567 };
  }
  private newSession(user: UserProfile): AuthSession {
    return { user, accessToken: 'demo-access', refreshToken: 'demo-refresh' };
  }

  async restoreSession() {
    await wait();
    return this.session;
  }
  async continueWithFpl() {
    await wait();
    return (this.session = this.newSession(this.user('demo-manager@fplboardman.local', 'Demo Manager')));
  }
  async requestEmailSignIn() {
    await wait();
    return { message: 'Enter 123456 in demo mode.', verificationPath: '/v1/auth/email/login/verify', expiresInSeconds: 600 };
  }
  async verifyEmailSignIn(email: string) {
    await wait();
    return (this.session = this.newSession({ ...this.user(email, 'Demo Manager'), emailVerified: true }));
  }
  async requestEmailVerification() {
    await wait();
    return { message: 'Enter 123456 in demo mode.', verificationPath: '/v1/me/email/verify', expiresInSeconds: 600 };
  }
  async verifyEmail(email: string) {
    await wait();
    const updated = { ...(this.session?.user ?? this.user(email)), email, emailVerified: true };
    this.session = this.newSession(updated);
    return updated;
  }
  async createQrLogin(): Promise<QrLogin> {
    await wait();
    return { id: uuid(), code: uuid().replace(/-/g, ''), pollToken: 'demo', expiresAt: new Date(Date.now() + 120_000), linkDays: 90 };
  }
  async pollQrLogin(): Promise<QrPoll> {
    await wait();
    return { status: 'pending', session: null };
  }
  async scanQrLogin() {
    await wait();
    return { label: 'Chrome on macOS', linkDays: 90 };
  }
  async approveQrLogin() {
    await wait();
    const now = new Date();
    this.links.unshift({ id: uuid(), label: 'Chrome on macOS', createdAt: now, expiresAt: new Date(Date.now() + 90 * 86400_000), lastUsedAt: now });
  }
  async declineQrLogin() {
    await wait();
  }
  async webLinks() {
    await wait();
    return [...this.links];
  }
  async revokeWebLink(id: string) {
    await wait();
    this.links = this.links.filter((l) => l.id !== id);
  }
  async logout() {
    await wait();
    this.session = null;
  }
  async dashboard() {
    await wait();
    return {
      user: this.session?.user ?? this.user('dean@example.com'),
      wallet: await this.wallet(),
      activeWagers: this.poolItems.filter(hasJoined).length,
      currentGameweek: 2,
      deadline: new Date(inDays(3, 18)),
      team: this.team,
    };
  }
  async linkTeam(entryId: number) {
    await wait();
    return (this.team = { entryId, teamName: 'Gameweek Architects', managerName: this.session?.user.fullName ?? 'Dean Miles', overallRank: 128450 });
  }
  async validateTeam(entryId: number) {
    await wait();
    return { entryId, teamName: 'Gameweek Architects', firstName: 'Dean', lastName: 'Miles', overallPoints: 132, gameweekPoints: 61, overallRank: 128450, currentGameweek: 2 };
  }
  async pools(opts: { gameweek?: number; view?: PoolView } = {}) {
    await wait();
    return this.poolItems.filter(
      (p) =>
        (opts.gameweek == null || p.gameweek === opts.gameweek) &&
        (opts.view === 'past' ? p.status === 'settled' && hasJoined(p) : !isFinished(p)),
    );
  }
  async gameweekHistory() {
    await wait();
    return [
      {
        gameweek: 1, gameweekStatus: 'finished', deadline: null, points: 74, position: 3, managers: 41, poolsEntered: 1,
        stakedCents: 100000, wonCents: 185000, isFinal: true,
        pools: [{ id: 'past-1', name: 'GW1 Auto Pool · ₦1,000', poolKind: 'auto', status: 'settled', stakeCents: 100000, entrants: 41, points: 74, rank: 3, payoutCents: 185000 }],
      },
    ];
  }
  async pool(id: string) {
    await wait();
    const item = this.poolItems.find((p) => p.id === id) ?? this.poolItems[0];
    const member = (displayName: string, rank: number) => ({ displayName, rank, points: 0, userId: displayName, status: 'active', payoutCents: 0, projectedCents: 0, isMe: displayName.includes('(you)') });
    return {
      ...item,
      leaderboard: [member('Olawale Mosuro', 1), member('Chuks Paul', 2), member('Dean Miles (you)', 3)],
      prizeSplit: [{ place: 1, amountCents: item.prizePoolCents, percent: 100 }],
    };
  }
  async createPool(c: CreatePoolCommand) {
    await wait();
    const item = pool({ id: uuid(), name: c.name, gameweek: c.gameweek, stake_cents: c.stakeCents, status: 'draft', deadline: inDays(4), rules: c.rules ?? '', draw_method: c.drawMethod, approval_required: c.approvalRequired ?? false });
    this.poolItems.push(item);
    return item;
  }
  async joinPool(id: string) {
    await wait();
    if (id === DEMO_RUMBLE_ID) {
      this.rumbleJoined = true;
      this.balance -= 100000;
      return pool({ id, name: 'Royal Rumble', gameweek: 21, stake_cents: 0, pool_kind: 'rumble', membership_status: 'active' });
    }
    const i = this.poolItems.findIndex((p) => p.id === id);
    const old = this.poolItems[i];
    const updated = { ...old, prizePoolCents: old.prizePoolCents + old.stakeCents, memberCount: old.memberCount + 1, membershipStatus: old.approvalRequired ? 'pending' : 'active' };
    this.poolItems[i] = updated;
    this.balance -= old.stakeCents;
    return updated;
  }
  async leavePool(id: string) {
    await wait();
    if (id === DEMO_RUMBLE_ID) {
      this.rumbleJoined = false;
      return pool({ id, name: 'Royal Rumble', gameweek: 21, stake_cents: 0, pool_kind: 'rumble', membership_status: null });
    }
    const i = this.poolItems.findIndex((p) => p.id === id);
    const old = this.poolItems[i];
    const updated = { ...old, prizePoolCents: old.prizePoolCents - old.stakeCents, memberCount: old.memberCount - 1, membershipStatus: null };
    this.poolItems[i] = updated;
    this.balance += old.stakeCents;
    return updated;
  }
  async poolByInvite() {
    await wait();
    return this.pool(this.poolItems[this.poolItems.length - 1].id);
  }
  async joinPoolByInvite() {
    return this.joinPool(this.poolItems[this.poolItems.length - 1].id);
  }
  async updatePool(id: string, a: Parameters<AppGateway['updatePool']>[1]) {
    await wait();
    const i = this.poolItems.findIndex((p) => p.id === id);
    const old = this.poolItems[i];
    return (this.poolItems[i] = { ...old, name: a.name, stakeCents: a.stakeCents, rules: a.rules ?? old.rules, drawMethod: a.drawMethod, maxMembers: a.maxMembers ?? null });
  }
  async deletePool(id: string, feeCents: number) {
    await wait();
    this.poolItems = this.poolItems.filter((p) => p.id !== id);
    this.balance -= feeCents;
  }
  async resetPoolInvite(id: string) {
    return this.pool(id);
  }
  async poolTerms() {
    return new PoolTerms();
  }
  async notifications() {
    await wait();
    return [...this.notificationItems];
  }
  async markNotificationRead() {
    await wait();
  }
  async challenges() {
    await wait();
    return [...this.challengeItems];
  }
  async createChallenge(a: { opponentTeamId: number; gameweek: number; stakeCents: number }) {
    await wait();
    const item = { id: uuid(), opponentName: 'FPL manager', opponentTeamId: a.opponentTeamId, gameweek: a.gameweek, stakeCents: a.stakeCents, status: 'accepted' };
    this.challengeItems.unshift(item);
    this.balance -= a.stakeCents;
    return item;
  }
  async wallet() {
    await wait();
    return { availableCents: this.balance, lockedCents: 100000, ledger: [...this.ledger] };
  }
  async walletBalance() {
    await wait();
    return { availableCents: this.balance, lockedCents: 100000 };
  }
  async creditWallet(amountCents: number) {
    await wait();
    this.balance += amountCents;
    this.ledger.unshift({ id: uuid(), kind: 'top_up', description: 'Top up', amountCents, createdAt: new Date(), meta: {} });
    return this.wallet();
  }
  async paymentOptions() {
    await wait();
    return { provider: 'globalpay', label: 'Zenith GlobalPay', available: true, minCents: 10000, maxCents: 100000000 };
  }
  async campaigns(placement: 'home' | 'pools') {
    await wait();
    return demoCampaigns.filter((c) => c.placements.includes(placement));
  }
  async campaign(slug: string) {
    await wait();
    const found = demoCampaigns.find((c) => c.slug === slug);
    if (!found) throw new AppException('Resource not found', 'validation', 'NOT_FOUND');
    return found;
  }
  private rumbleJoined = false;
  async rumble() {
    await wait();
    return demoRumble(this.rumbleJoined);
  }
  async rumbleRound(gameweek: number) {
    await wait();
    return demoRound(gameweek);
  }
  async rumbleTable(filter: RumbleTableFilter) {
    await wait();
    return demoTable(filter);
  }
  async initializePayment(a: { amountCents: number; callbackUrl: string }) {
    await wait();
    return { id: uuid(), userId: 'demo-user', provider: 'globalpay', credentialMode: 'test', reference: 'demo-payment', amountCents: a.amountCents, currency: 'NGN', status: 'pending', checkoutUrl: a.callbackUrl };
  }
  async verifyPayment(reference: string) {
    await wait();
    return { id: 'demo-payment-id', userId: 'demo-user', provider: 'paystack', credentialMode: 'test', reference, amountCents: 100000, currency: 'NGN', status: 'succeeded', checkoutUrl: null };
  }
  async banks() {
    await wait();
    return banks;
  }
  async bankAccount() {
    await wait();
    return this.bank;
  }
  async resolveBankAccount(a: { bankCode: string; accountNumber: string }) {
    await wait();
    return {
      provider: '',
      bankCode: a.bankCode,
      bankName: (banks.find((b) => b.code === a.bankCode) ?? banks[0]).name,
      accountNumber: a.accountNumber,
      accountName: (this.session?.user.fullName ?? 'Demo Manager').toUpperCase(),
    };
  }
  async saveBankAccount(a: { bankCode: string; accountNumber: string }) {
    return (this.bank = await this.resolveBankAccount(a));
  }
  async deleteBankAccount() {
    await wait();
    this.bank = null;
  }
  async withdrawals() {
    await wait();
    return { items: [...this.withdrawalItems], minimumCents: 100000 };
  }
  async requestWithdrawal(a: { amountCents: number }) {
    await wait();
    const item: Withdrawal = { id: uuid(), reference: 'wd_demo', amountCents: a.amountCents, status: 'pending_approval', createdAt: new Date(), bank: this.bank, reason: '' };
    this.withdrawalItems.unshift(item);
    this.balance -= a.amountCents;
    this.ledger.unshift({ id: uuid(), kind: 'withdrawal', description: `Withdrawal to ${this.bank ? bankSummary(this.bank) : 'bank'}`, amountCents: -a.amountCents, createdAt: new Date(), meta: {} });
    return item;
  }
  async updateSettings(settings: AppSettings) {
    await wait();
    return settings;
  }
}
