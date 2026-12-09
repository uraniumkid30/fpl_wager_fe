import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';

import { money } from '@/core/format';
import { Rumble, RumbleMe, RumbleTableRow, RumbleView } from '@/domain/models';
import { campaignThemes } from '@/features/campaigns/themes';
import { GOLD } from './parts';
import { requireLinkedFplTeam } from '@/features/team/linkTeam';
import { openTopUpIfInsufficientFunds } from '@/features/wallet/insufficientFunds';
import { gateway } from '@/state/gateway';
import { afterPoolAction, invalidate, keys, useRumble } from '@/state/queries';
import { AppSpacing, Brand, alpha, useScheme } from '@/theme/theme';
import { FilledButton } from '@/ui/Buttons';
import { Icon } from '@/ui/Icon';
import { AppHeader, MaxWidth, RefreshScroll, Scaffold } from '@/ui/Scaffold';
import { T } from '@/ui/Text';
import { AppNotice } from '@/ui/notice';
import { confirm } from '@/ui/overlay';
import { AsyncContent, EmptyState, GradientPanel, ProgressBar, useNow } from '@/ui/widgets';

const theme = campaignThemes.rumble;
const HOW_IT_WORKS = '/campaigns/royal-rumble';

/** The Royal Rumble tab: join, follow the eliminations, see who is left. */
export function RumbleScreen() {
  const query = useRumble();
  return (
    <Scaffold appBar={<AppHeader title="Royal Rumble" />}>
      <AsyncContent
        query={query}
        keepDataOnError
        onRetry={() => invalidate(keys.rumble)}
        data={(view) => (view ? <Body view={view} /> : <NoRumble />)}
      />
    </Scaffold>
  );
}

function NoRumble() {
  return (
    <RefreshScroll onRefresh={() => invalidate(keys.rumble)} contentContainerStyle={{ padding: AppSpacing.md, paddingBottom: 40 }}>
      <MaxWidth width={760}>
        <View style={{ paddingVertical: 40 }}>
          <EmptyState
            icon="sports_kabaddi"
            title="No Royal Rumble right now"
            message="The next season-long elimination will appear here as soon as entries open."
          />
        </View>
        <FilledButton label="How the Royal Rumble works" icon="menu_book_rounded" tonal onPress={() => router.push(HOW_IT_WORKS)} />
      </MaxWidth>
    </RefreshScroll>
  );
}

function Body({ view }: { view: RumbleView }) {
  const { rumble, me, leaders } = view;
  return (
    <RefreshScroll onRefresh={() => invalidate(keys.rumble)} contentContainerStyle={{ padding: AppSpacing.md, paddingBottom: 40 }}>
      <MaxWidth width={760}>
        <Hero rumble={rumble} me={me} />
        {rumble.status !== 'open' && rumble.status !== 'cancelled' ? <Progress rumble={rumble} /> : null}
        <View style={{ height: 20 }} />
        <LeagueTableCard rumble={rumble} me={me} leaders={leaders} />
        <Rules rumble={rumble} />
      </MaxWidth>
    </RefreshScroll>
  );
}

// ---------------------------------------------------------------- hero

function statusBadge(rumble: Rumble): { label: string; live: boolean } {
  switch (rumble.status) {
    case 'open':
      return { label: 'Entries open', live: true };
    case 'locked':
    case 'scoring':
      return { label: liveGameweek(rumble) ? `Live · GW${liveGameweek(rumble)}` : 'In play', live: true };
    case 'settled':
      return { label: 'Finished', live: false };
    default:
      return { label: 'Cancelled', live: false };
  }
}

/** The gameweek being played, if it is one of the Rumble's. */
function liveGameweek(rumble: Rumble): number | null {
  const live = rumble.rounds.find((r) => !r.final);
  return live ? live.gameweek : null;
}

function Hero({ rumble, me }: { rumble: Rumble; me: RumbleMe }) {
  const badge = statusBadge(rumble);
  return (
    <LinearGradient
      colors={theme.colors}
      locations={[0, 0.55, 1]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ borderRadius: 28, overflow: 'hidden', padding: 20, paddingTop: 22, boxShadow: `0px 16px 34px ${alpha(theme.colors[0], 0.28)}` }}
    >
      <View pointerEvents="none" style={{ position: 'absolute', width: 260, height: 260, borderRadius: 130, right: -90, top: -110, backgroundColor: alpha(theme.glow, 0.22) }} />
      <View pointerEvents="none" style={{ position: 'absolute', right: -26, bottom: -30, opacity: 0.12, transform: [{ rotate: '-12deg' }] }}>
        <Icon name={theme.icon} size={190} color={Brand.white} />
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Pill dot={badge.live ? theme.accent : undefined} label={badge.label.toUpperCase()} />
        <Pill label={`GW${rumble.startGameweek} – GW${rumble.endGameweek}`} subtle />
      </View>

      <T v="headlineMedium" w={900} color={Brand.white} style={{ marginTop: 14, letterSpacing: -0.8 }}>
        {rumble.name}
      </T>

      <View style={{ marginTop: 10 }}>
        <T v="labelSmall" color={alpha(Brand.white, 0.66)} style={{ letterSpacing: 1 }}>
          {rumble.status === 'settled' ? 'PRIZE · PAID' : rumble.fixedPrizeCents != null ? 'PRIZE TO BE WON · WINNER TAKES ALL' : 'PRIZE POOL · WINNER TAKES ALL'}
        </T>
        <T mono w={800} color={Brand.white} style={{ fontSize: 34, lineHeight: 42, letterSpacing: -1 }}>
          {whole(rumble.prizePoolCents)}
        </T>
      </View>

      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
        <Stat label="Entry" value={entryLabel(rumble)} />
        <Stat label={rumble.status === 'open' ? 'Managers' : 'Standing'} value={short(rumble.status === 'open' ? rumble.entrants : rumble.alive)} />
        <Stat label="Drop" value={rumble.eliminationsPerGameweek === 0 ? 'Auto' : `${rumble.eliminationsPerGameweek}/GW`} />
      </View>

      {rumble.status === 'open' && rumble.entryDeadline ? <Countdown to={rumble.entryDeadline} gameweek={rumble.entryGameweek} /> : null}

      <MeStrip rumble={rumble} me={me} />

      <Actions rumble={rumble} me={me} />
    </LinearGradient>
  );
}

function Pill({ label, dot, subtle }: { label: string; dot?: string; subtle?: boolean }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 999,
        backgroundColor: alpha(subtle ? Brand.midnight : Brand.white, subtle ? 0.35 : 0.14),
        borderWidth: subtle ? 0 : 1,
        borderColor: alpha(Brand.white, 0.18),
      }}
    >
      {dot ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: dot }} /> : null}
      <T v="labelSmall" mono={subtle} w={800} color={Brand.white} style={{ letterSpacing: subtle ? 0 : 0.8 }}>
        {label}
      </T>
    </View>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 14, backgroundColor: alpha(Brand.midnight, 0.32) }}>
      <T v="labelSmall" color={alpha(Brand.white, 0.62)} style={{ fontSize: 10, lineHeight: 13, letterSpacing: 0.8 }}>
        {label.toUpperCase()}
      </T>
      <T v="titleMedium" w={800} color={Brand.white} numberOfLines={1}>
        {value}
      </T>
    </View>
  );
}

function Countdown({ to, gameweek }: { to: Date; gameweek: number }) {
  const now = useNow();
  const total = Math.max(0, Math.floor((to.getTime() - now.getTime()) / 1000));
  const parts: [number, string][] = [
    [Math.floor(total / 86400), 'days'],
    [Math.floor(total / 3600) % 24, 'hrs'],
    [Math.floor(total / 60) % 60, 'min'],
    [total % 60, 'sec'],
  ];
  return (
    <View style={{ marginTop: 16 }}>
      <T v="labelMedium" w={700} color={theme.accent}>
        {total > 0 ? `Entries close at the GW${gameweek} deadline` : 'Entries are closing'}
      </T>
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
        {parts.map(([n, unit]) => (
          <View key={unit} style={{ flex: 1, maxWidth: 78, paddingVertical: 8, borderRadius: 12, alignItems: 'center', backgroundColor: alpha(Brand.midnight, 0.45) }}>
            <T v="titleLarge" mono w={800} color={Brand.white}>
              {String(n).padStart(2, '0')}
            </T>
            <T v="labelSmall" color={alpha(Brand.white, 0.6)}>
              {unit}
            </T>
          </View>
        ))}
      </View>
    </View>
  );
}

function MeStrip({ rumble, me }: { rumble: Rumble; me: RumbleMe }) {
  let icon = 'person_add_alt_1_rounded';
  let text = '';
  let color: string = Brand.white;
  if (me.status === 'winner') {
    icon = 'emoji_events_rounded';
    color = GOLD;
    text = me.payoutCents > 0 ? `Champion! You won ${money(me.payoutCents)}.` : 'Champion! You are the last manager standing.';
  } else if (me.status === 'eliminated') {
    icon = 'heart_broken_rounded';
    text = `You were eliminated in Gameweek ${me.eliminatedGameweek}. Thanks for playing.`;
  } else if (me.joined && rumble.status === 'open') {
    icon = 'check_circle_rounded';
    color = theme.accent;
    text = `You're in. Eliminations start in Gameweek ${rumble.startGameweek}. You can leave until entries close.`;
  } else if (me.joined) {
    icon = 'local_fire_department_rounded';
    color = theme.accent;
    text = me.position > 0 ? `You're still standing · ${ordinal(me.position)} of ${rumble.alive}` : "You're still standing.";
  } else if (rumble.status === 'open') {
    return null; // the join button says it all
  } else if (rumble.status === 'cancelled') {
    icon = 'block_rounded';
    text = 'Not enough managers entered, so every entry fee was refunded.';
  } else {
    icon = 'lock_clock_rounded';
    text = `Entries closed at the Gameweek ${rumble.entryGameweek} deadline. Follow the drop below.`;
  }
  return (
    <View
      style={{
        marginTop: 16,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        padding: 12,
        borderRadius: 16,
        backgroundColor: alpha(Brand.midnight, 0.4),
        borderWidth: 1,
        borderColor: alpha(Brand.white, 0.12),
      }}
    >
      <Icon name={icon} size={22} color={color} />
      <T v="bodyMedium" w={700} color={Brand.white} style={{ flex: 1 }}>
        {text}
      </T>
    </View>
  );
}

function Actions({ rumble, me }: { rumble: Rumble; me: RumbleMe }) {
  const [busy, setBusy] = useState(false);
  const canJoin = rumble.status === 'open' && !me.joined;
  // Managers can change their mind until entries close.
  const canLeave = rumble.status === 'open' && me.joined && me.status === 'alive';
  const leave = async () => {
    const free = rumble.stakeCents === 0;
    const ok = await confirm({
      title: 'Leave the Royal Rumble?',
      message: free
        ? 'You can join again until entries close.'
        : `Your ${whole(rumble.stakeCents)} entry fee goes back to your wallet. You can join again until entries close.`,
      confirmLabel: 'Leave',
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await gateway.leavePool(rumble.poolId);
      afterPoolAction();
      AppNotice.success(free ? 'You left the Royal Rumble.' : 'You left the Royal Rumble. Your entry fee is back in your wallet.');
    } catch (error) {
      invalidate(keys.rumble);
      AppNotice.error(error ?? 'You could not leave the Royal Rumble. Entries may have just closed.');
    } finally {
      setBusy(false);
    }
  };
  const join = async () => {
    if (!(await requireLinkedFplTeam('pool'))) return;
    const free = rumble.stakeCents === 0;
    const fee = whole(rumble.stakeCents);
    const prize = rumble.fixedPrizeCents != null ? `the ${whole(rumble.fixedPrizeCents)} prize` : 'the prize pool';
    const ok = await confirm({
      title: 'Join the Royal Rumble?',
      message: `${free ? 'It is free to enter.' : `${fee} comes out of your wallet now.`} Eliminations run from Gameweek ${rumble.startGameweek} to ${rumble.endGameweek}, and the last manager standing takes ${prize}.`,
      confirmLabel: free ? 'Join for free' : `Join for ${fee}`,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await gateway.joinPool(rumble.poolId);
      afterPoolAction();
      AppNotice.success("You're in the Royal Rumble. Good luck!");
    } catch (error) {
      invalidate(keys.rumble);
      if (!openTopUpIfInsufficientFunds(error)) AppNotice.error(error ?? 'You could not join the Royal Rumble.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ flexDirection: 'row', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
      {canJoin ? (
        <Pressable
          onPress={join}
          disabled={busy}
          accessibilityRole="button"
          style={({ pressed }) => ({
            flexGrow: 1,
            minWidth: 170,
            height: 50,
            borderRadius: 999,
            backgroundColor: theme.accent,
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'row',
            gap: 8,
            opacity: busy ? 0.6 : pressed ? 0.85 : 1,
          })}
        >
          <Icon name="sports_kabaddi" size={20} color={Brand.boardroomPurple} />
          <T v="labelLarge" w={800} color={Brand.boardroomPurple}>
            {busy ? 'Joining…' : rumble.stakeCents === 0 ? 'Join for free' : `Join for ${whole(rumble.stakeCents)}`}
          </T>
        </Pressable>
      ) : null}
      {canLeave ? (
        <Pressable
          onPress={leave}
          disabled={busy}
          accessibilityRole="button"
          style={({ pressed }) => ({
            flexGrow: 1,
            minWidth: 150,
            height: 50,
            borderRadius: 999,
            borderWidth: 1.5,
            borderColor: alpha(Brand.redCardPink, 0.8),
            backgroundColor: alpha(Brand.redCardPink, pressed ? 0.3 : 0.14),
            alignItems: 'center',
            justifyContent: 'center',
            flexDirection: 'row',
            gap: 8,
            opacity: busy ? 0.6 : 1,
          })}
        >
          <Icon name="logout_rounded" size={18} color={Brand.white} />
          <T v="labelLarge" w={800} color={Brand.white}>
            {busy ? 'Leaving…' : 'Leave'}
          </T>
        </Pressable>
      ) : null}
      <Pressable
        onPress={() => router.push(rumble.campaignSlug ? `/campaigns/${rumble.campaignSlug}` : HOW_IT_WORKS)}
        accessibilityRole="button"
        style={({ pressed }) => ({
          flexGrow: 1,
          minWidth: 150,
          height: 50,
          borderRadius: 999,
          borderWidth: 1.5,
          borderColor: alpha(Brand.white, 0.5),
          backgroundColor: alpha(Brand.white, pressed ? 0.16 : 0.06),
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          gap: 8,
        })}
      >
        <Icon name="menu_book_rounded" size={18} color={Brand.white} />
        <T v="labelLarge" w={800} color={Brand.white}>
          How it works
        </T>
      </Pressable>
    </View>
  );
}

// ---------------------------------------------------------------- progress

/** How many drop in a gameweek: the same rule as the server. */
function dropsIn(alive: number, gameweek: number, end: number, fixed: number) {
  if (alive <= 1) return 0;
  if (gameweek >= end) return alive - 1;
  let count = fixed > 0 ? fixed : Math.ceil((alive - 1) / (end - gameweek + 1));
  if (count > alive - 1) count = alive - 1;
  return count;
}

function Progress({ rumble }: { rumble: Rumble }) {
  const s = useScheme();
  const span = rumble.endGameweek - rumble.startGameweek + 1;
  const done = rumble.processedGameweek == null ? 0 : rumble.processedGameweek - rumble.startGameweek + 1;
  const next = rumble.processedGameweek == null ? rumble.startGameweek : rumble.processedGameweek + 1;
  const live = liveGameweek(rumble);
  const finished = rumble.status === 'settled';
  const drop = dropsIn(rumble.alive, next, rumble.endGameweek, rumble.eliminationsPerGameweek);
  return (
    <GradientPanel style={{ marginTop: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <T v="titleMedium" w={800}>
          {finished ? 'The Rumble is over' : live ? `Gameweek ${live} is live` : `Next up: Gameweek ${next}`}
        </T>
        <T v="labelMedium" mono color={s.onSurfaceVariant}>
          {Math.min(done, span)}/{span} GWs
        </T>
      </View>
      <View style={{ marginTop: 10 }}>
        <ProgressBar value={span > 0 ? Math.min(done, span) / span : 0} color={theme.colors[0]} />
      </View>
      {!finished ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 }}>
          <Icon name="trending_down_rounded" size={18} color={Brand.redCardPink} />
          <T v="bodyMedium" color={s.onSurfaceVariant} style={{ flex: 1 }}>
            {drop === 1
              ? 'The lowest score is eliminated'
              : `The bottom ${drop} are eliminated`}{' '}
            when FPL confirms Gameweek {next}.{live ? ' The live table updates as matches finish.' : ''}
          </T>
        </View>
      ) : null}
    </GradientPanel>
  );
}

// ---------------------------------------------------------------- league table

/** The way into the league table: counts, the reader's place and the top three. */
function LeagueTableCard({ rumble, me, leaders }: { rumble: Rumble; me: RumbleMe; leaders: RumbleTableRow[] }) {
  const s = useScheme();
  const open = rumble.status === 'open';
  const go = () => router.push('/league-table');
  return (
    <Pressable onPress={go} accessibilityRole="button" accessibilityLabel="Open the league table" style={({ pressed }) => ({ opacity: pressed ? 0.9 : 1 })}>
      <GradientPanel>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: alpha(theme.colors[0], 0.14) }}>
            <Icon name="leaderboard_rounded" size={24} color={theme.colors[0]} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <T v="titleMedium" w={800}>
              League table
            </T>
            <T v="labelMedium" color={s.onSurfaceVariant} numberOfLines={2}>
              {open
                ? `${grouped(rumble.entrants)} ${rumble.entrants === 1 ? 'manager' : 'managers'} in so far`
                : `${grouped(rumble.alive)} of ${grouped(rumble.entrants)} standing`}
              {me.joined && me.position > 0 && !open ? ` · you are ${ordinal(me.position)}` : ''}
            </T>
          </View>
          <Icon name="chevron_right" size={26} color={s.onSurfaceVariant} />
        </View>
        {leaders.length > 0 && !open ? (
          <View style={{ marginTop: 12, borderTopWidth: 1, borderTopColor: s.divider, paddingTop: 6 }}>
            {leaders.map((row) => (
              <View key={row.userId} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6 }}>
                <T v="titleSmall" mono w={800} color={row.position === 1 ? GOLD : s.onSurfaceVariant} style={{ width: 30 }}>
                  {row.position}
                </T>
                <T v="bodyMedium" w={700} numberOfLines={1} style={{ flex: 1 }}>
                  {row.displayName}
                </T>
                {row.lastPoints != null ? (
                  <T v="labelMedium" mono color={s.onSurfaceVariant}>
                    {row.lastPoints} pts · GW{row.lastGameweek}
                  </T>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
        <View style={{ marginTop: 12 }}>
          <FilledButton label="View league table" icon="leaderboard_rounded" tonal height={46} onPress={go} />
        </View>
        <T v="labelSmall" color={s.onSurfaceVariant} center style={{ marginTop: 8 }}>
          Search managers, filter by gameweek or date
        </T>
      </GradientPanel>
    </Pressable>
  );
}

/** "Free" or the fee. */
function entryLabel(rumble: Rumble) {
  return rumble.stakeCents === 0 ? 'Free' : whole(rumble.stakeCents);
}

/** 2,164 · 48.2k · 200k: fits the small stat boxes. */
function short(n: number) {
  if (n < 10000) return grouped(n);
  return n < 100000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : `${Math.round(n / 1000)}k`;
}

function grouped(n: number) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

// ---------------------------------------------------------------- rules

function Rules({ rumble }: { rumble: Rumble }) {
  const s = useScheme();
  const items: [string, string][] = [
    [
      'how_to_reg_rounded',
      rumble.status === 'open'
        ? `Join before the Gameweek ${rumble.entryGameweek} deadline. Entries close then.`
        : `Entries closed at the Gameweek ${rumble.entryGameweek} deadline.`,
    ],
    [
      'trending_down_rounded',
      rumble.eliminationsPerGameweek === 0
        ? `Each gameweek from ${rumble.startGameweek} the lowest scores drop, spread so one manager is left after GW${rumble.endGameweek}.`
        : `${rumble.eliminationsPerGameweek} drop each gameweek from GW${rumble.startGameweek}; in GW${rumble.endGameweek} everyone but the top manager drops.`,
    ],
    ['swap_horiz_rounded', "Hits don't count: make as many transfers as you like."],
    ['balance_rounded', 'Level on points? Captain points decide, then goals scored by your team, then overall rank.'],
    [
      'emoji_events_rounded',
      rumble.fixedPrizeCents != null
        ? `${rumble.stakeCents === 0 ? 'Free to enter. ' : ''}The last manager standing takes the ${whole(rumble.fixedPrizeCents)} prize, put up by FPLboardman.`
        : 'The last manager standing takes the whole prize pool.',
    ],
  ];
  return (
    <GradientPanel style={{ marginTop: 20 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <T v="titleMedium" w={800}>
          The rules
        </T>
        <Pressable onPress={() => router.push(rumble.campaignSlug ? `/campaigns/${rumble.campaignSlug}` : HOW_IT_WORKS)} hitSlop={8}>
          <T v="labelLarge" w={800} color={s.primary}>
            How it works
          </T>
        </Pressable>
      </View>
      {items.map(([icon, text]) => (
        <View key={text} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 14 }}>
          <View style={{ width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: alpha(theme.colors[0], 0.12) }}>
            <Icon name={icon} size={17} color={s.dark ? theme.accent : theme.colors[0]} />
          </View>
          <T v="bodyMedium" style={{ flex: 1, marginTop: 5 }}>
            {text}
          </T>
        </View>
      ))}
    </GradientPanel>
  );
}

/** "₦81,700" (kobo only when there are some). */
function whole(cents: number) {
  return money(cents).replace(/\.00$/, '');
}

function ordinal(n: number) {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${tail}`;
}
