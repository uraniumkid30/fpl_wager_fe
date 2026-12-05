import * as Crypto from 'expo-crypto';

import { AppException } from './errors';
import {
  Campaign,
  RumbleRoundRow,
  RumbleStanding,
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

function demoRumble(joined: boolean): RumbleView {
  if (!rumbleInPlay()) {
    const rumble = parseRumble({
      pool_id: DEMO_RUMBLE_ID, campaign_slug: 'royal-rumble', name: 'Royal Rumble', stake_cents: 100000, status: 'open',
      entry_gameweek: 21, entry_deadline: inDays(9, 5), start_gameweek: 21, end_gameweek: 38, eliminations_per_gameweek: 0,
      processed_gameweek: null, current_gameweek: 14, entrants: 86 + (joined ? 1 : 0), alive: 86 + (joined ? 1 : 0),
      prize_pool_cents: (86 + (joined ? 1 : 0)) * 95000, rounds: [],
    });
    const standings: RumbleStanding[] = demoNames.slice(0, 12).map((n, i) => ({
      position: i + 1, userId: n, displayName: n, teamName: teamOf(n), status: 'alive', eliminatedGameweek: null,
      lastPoints: null, lastGameweek: null, roundsSurvived: 0, payoutCents: 0,
    }));
    return { rumble, me: { joined, status: joined ? 'alive' : 'none', position: 0, eliminatedGameweek: null, payoutCents: 0 }, standings };
  }
  const out: Record<string, number> = { 'Segun Ige': 12, 'Lola Fashola': 13, 'Uche Okoro': 14 };
  const standings: RumbleStanding[] = demoNames.map((n, i) => ({
    position: i + 1, userId: n, displayName: n === 'Dean Miles' ? 'Dean Miles' : n, teamName: teamOf(n),
    status: out[n] ? 'eliminated' : 'alive', eliminatedGameweek: out[n] ?? null,
    lastPoints: out[n] ? 31 + i : 78 - i * 2, lastGameweek: out[n] ?? 15, roundsSurvived: out[n] ? out[n] - 12 : 3, payoutCents: 0,
  }));
  const rumble = parseRumble({
    pool_id: DEMO_RUMBLE_ID, campaign_slug: 'royal-rumble', name: 'Royal Rumble', stake_cents: 100000, status: 'locked',
    entry_gameweek: 12, entry_deadline: inDays(-21), start_gameweek: 12, end_gameweek: 38, eliminations_per_gameweek: 0,
    processed_gameweek: 14, current_gameweek: 15, entrants: 24, alive: 21, prize_pool_cents: 24 * 95000,
    rounds: [
      { gameweek: 15, final: false, eliminated: 1, players: 21 },
      { gameweek: 14, final: true, eliminated: 1, players: 22 },
      { gameweek: 13, final: true, eliminated: 1, players: 23 },
      { gameweek: 12, final: true, eliminated: 1, players: 24 },
    ],
  });
  return { rumble, me: { joined: true, status: 'alive', position: 7, eliminatedGameweek: null, payoutCents: 0 }, standings };
}

function demoRound(gameweek: number): RumbleRoundRow[] {
  const dropped: Record<number, string> = { 12: 'Segun Ige', 13: 'Lola Fashola', 14: 'Uche Okoro' };
  const players = demoNames.filter((n) => !Object.entries(dropped).some(([gw, name]) => name === n && Number(gw) < gameweek));
  return players.map((n, i) => {
    const last = i === players.length - 1;
    return {
      position: i + 1, userId: n, displayName: n, teamName: teamOf(n), points: Math.max(18, 82 - i * 2 - (gameweek % 3)),
      captainPoints: 4 + ((i * 7) % 20), goals: (i * 3) % 5, overallRank: 120000 + i * 35000, eliminated: last, final: gameweek < 15,
    };
  });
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
      return pool({ id, name: 'Royal Rumble', gameweek: 21, stake_cents: 100000, pool_kind: 'rumble', membership_status: 'active' });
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
