import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { money } from '@/core/format';
import { Rumble, RumbleMe, RumbleRoundRow, RumbleStanding, RumbleView } from '@/domain/models';
import { campaignThemes } from '@/features/campaigns/themes';
import { requireLinkedFplTeam } from '@/features/team/linkTeam';
import { openTopUpIfInsufficientFunds } from '@/features/wallet/insufficientFunds';
import { gateway } from '@/state/gateway';
import { afterPoolAction, invalidate, keys, useRumble, useRumbleRound } from '@/state/queries';
import { AppSpacing, Brand, alpha, useScheme } from '@/theme/theme';
import { FilledButton } from '@/ui/Buttons';
import { Icon } from '@/ui/Icon';
import { SegmentedButton } from '@/ui/Inputs';
import { AppHeader, MaxWidth, RefreshScroll, Scaffold } from '@/ui/Scaffold';
import { T } from '@/ui/Text';
import { AppNotice } from '@/ui/notice';
import { confirm } from '@/ui/overlay';
import { AsyncContent, EmptyState, GradientPanel, Loading, ProgressBar, useNow } from '@/ui/widgets';

const theme = campaignThemes.rumble;
const GOLD = '#F5A524';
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
  const { rumble, me, standings } = view;
  const scheme = useScheme();
  const [tab, setTab] = useState<'table' | 'gameweeks'>('table');
  const hasRounds = rumble.rounds.length > 0;
  return (
    <RefreshScroll onRefresh={() => invalidate(keys.rumble)} contentContainerStyle={{ padding: AppSpacing.md, paddingBottom: 40 }}>
      <MaxWidth width={760}>
        <Hero rumble={rumble} me={me} />
        {rumble.status !== 'open' && rumble.status !== 'cancelled' ? <Progress rumble={rumble} /> : null}
        <View style={{ marginTop: 20, marginBottom: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <T v="titleLarge" w={800}>
            {rumble.status === 'open' ? 'Managers in' : 'The table'}
          </T>
          <T v="labelMedium" color={scheme.onSurfaceVariant}>
            {rumble.status === 'open' ? `${rumble.entrants} entered` : `${rumble.alive} of ${rumble.entrants} standing`}
          </T>
        </View>
        {hasRounds ? (
          <View style={{ marginBottom: 12 }}>
            <SegmentedButton
              segments={[
                { value: 'table', label: 'Standings', icon: 'leaderboard_rounded' },
                { value: 'gameweeks', label: 'By gameweek', icon: 'calendar_view_week_rounded' },
              ]}
              selected={tab}
              onChange={setTab}
            />
          </View>
        ) : null}
        {tab === 'gameweeks' && hasRounds ? <Rounds rumble={rumble} /> : <Standings rumble={rumble} standings={standings} />}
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
          {rumble.status === 'settled' ? 'PRIZE POOL · PAID' : 'PRIZE POOL · WINNER TAKES ALL'}
        </T>
        <T mono w={800} color={Brand.white} style={{ fontSize: 34, lineHeight: 42, letterSpacing: -1 }}>
          {whole(rumble.prizePoolCents)}
        </T>
      </View>

      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
        <Stat label="Entry" value={whole(rumble.stakeCents)} />
        <Stat label={rumble.status === 'open' ? 'Managers' : 'Standing'} value={rumble.status === 'open' ? `${rumble.entrants}` : `${rumble.alive}/${rumble.entrants}`} />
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
    text = `You're in. Eliminations start in Gameweek ${rumble.startGameweek}.`;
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
  const join = async () => {
    if (!(await requireLinkedFplTeam('pool'))) return;
    const fee = whole(rumble.stakeCents);
    const ok = await confirm({
      title: 'Join the Royal Rumble?',
      message: `${fee} comes out of your wallet now. Eliminations run from Gameweek ${rumble.startGameweek} to ${rumble.endGameweek}, and the last manager standing takes the prize pool.`,
      confirmLabel: `Join for ${fee}`,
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
            {busy ? 'Joining…' : `Join for ${whole(rumble.stakeCents)}`}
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

// ---------------------------------------------------------------- tables

function Standings({ rumble, standings }: { rumble: Rumble; standings: RumbleStanding[] }) {
  const s = useScheme();
  if (standings.length === 0) {
    return (
      <GradientPanel>
        <T v="bodyMedium" color={s.onSurfaceVariant} center>
          {rumble.status === 'open' ? 'Be the first manager in.' : 'Nobody entered this Rumble.'}
        </T>
      </GradientPanel>
    );
  }
  const open = rumble.status === 'open';
  return (
    <GradientPanel padding={6}>
      {standings.map((row, index) => (
        <StandingRow key={row.userId} row={row} open={open} last={index === standings.length - 1} />
      ))}
    </GradientPanel>
  );
}

function StandingRow({ row, open, last }: { row: RumbleStanding; open: boolean; last: boolean }) {
  const s = useScheme();
  const out = row.status === 'eliminated';
  const status =
    row.status === 'winner'
      ? { label: 'Winner', color: GOLD, icon: 'emoji_events_rounded' }
      : out
        ? { label: `Out · GW${row.eliminatedGameweek}`, color: s.error, icon: 'close_rounded' }
        : { label: open ? 'In' : 'Alive', color: s.positive, icon: 'favorite_rounded' };
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 11,
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: s.divider,
        opacity: out ? 0.62 : 1,
      }}
    >
      {open ? (
        <Avatar name={row.displayName} />
      ) : (
        <T v="titleSmall" mono w={800} color={row.status === 'winner' ? GOLD : s.onSurfaceVariant} style={{ width: 34 }}>
          {row.position}
        </T>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <T v="bodyLarge" w={700} numberOfLines={1}>
          {row.displayName}
        </T>
        <T v="labelMedium" color={s.onSurfaceVariant} numberOfLines={1}>
          {row.teamName || 'FPL team'}
          {row.lastPoints != null ? ` · ${row.lastPoints} pts in GW${row.lastGameweek}` : ''}
        </T>
      </View>
      <StatusChip {...status} />
    </View>
  );
}

/** Initials in a circle, for the list of managers before the table exists. */
function Avatar({ name }: { name: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
  return (
    <View style={{ width: 34, height: 34, borderRadius: 17, marginRight: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: alpha(theme.colors[0], 0.14) }}>
      <T v="labelLarge" w={800} color={theme.colors[0]}>
        {initials || '?'}
      </T>
    </View>
  );
}

function StatusChip({ label, color, icon }: { label: string; color: string; icon: string }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        marginLeft: 8,
        paddingHorizontal: 9,
        paddingVertical: 4,
        borderRadius: 999,
        backgroundColor: alpha(color, 0.14),
      }}
    >
      <Icon name={icon} size={13} color={color} />
      <T v="labelSmall" w={800} color={color}>
        {label}
      </T>
    </View>
  );
}

function Rounds({ rumble }: { rumble: Rumble }) {
  const s = useScheme();
  const [picked, setPicked] = useState<number>(rumble.rounds[0]?.gameweek ?? 0);
  const info = rumble.rounds.find((r) => r.gameweek === picked) ?? rumble.rounds[0];
  const round = useRumbleRound(info?.gameweek ?? null);
  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 12 }}>
        {rumble.rounds.map((r) => {
          const on = r.gameweek === info?.gameweek;
          return (
            <Pressable
              key={r.gameweek}
              onPress={() => setPicked(r.gameweek)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={{
                paddingHorizontal: 14,
                height: 36,
                borderRadius: 999,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                backgroundColor: on ? theme.colors[1] : 'transparent',
                borderWidth: 1,
                borderColor: on ? theme.colors[1] : s.outline,
              }}
            >
              {!r.final ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: on ? theme.accent : Brand.redCardPink }} /> : null}
              <T v="labelLarge" mono w={800} color={on ? Brand.white : s.onSurface}>
                GW{r.gameweek}
              </T>
            </Pressable>
          );
        })}
      </ScrollView>
      {info ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <Icon name={info.final ? 'verified_rounded' : 'bolt_rounded'} size={18} color={info.final ? s.positive : Brand.redCardPink} />
          <T v="bodyMedium" color={s.onSurfaceVariant} style={{ flex: 1 }}>
            {info.final
              ? `Final · ${info.players} played, ${info.eliminated} eliminated`
              : `Live · provisional. The red rows would drop if it ended now.`}
          </T>
        </View>
      ) : null}
      {round.data ? (
        <GradientPanel padding={6}>
          <RoundHeader />
          {round.data.map((row, index) => (
            <RoundRow key={row.userId} row={row} last={index === round.data.length - 1} />
          ))}
        </GradientPanel>
      ) : round.isError ? (
        <T color={s.error}>The gameweek could not be loaded. Pull to try again.</T>
      ) : (
        <Loading />
      )}
    </View>
  );
}

function RoundHeader() {
  const s = useScheme();
  const cell = (text: string, width?: number, align: 'left' | 'right' = 'right') => (
    <T v="labelSmall" w={700} color={s.onSurfaceVariant} style={{ width, flex: width ? undefined : 1, textAlign: align, letterSpacing: 0.6 }}>
      {text}
    </T>
  );
  return (
    <View style={{ flexDirection: 'row', paddingHorizontal: 10, paddingTop: 8, paddingBottom: 6 }}>
      {cell('#', 34, 'left')}
      {cell('MANAGER', undefined, 'left')}
      {cell('C', 36)}
      {cell('PTS', 46)}
    </View>
  );
}

function RoundRow({ row, last }: { row: RumbleRoundRow; last: boolean }) {
  const s = useScheme();
  const danger = row.eliminated;
  const tint = danger ? Brand.redCardPink : undefined;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 10,
        borderRadius: danger ? 12 : 0,
        backgroundColor: tint ? alpha(tint, 0.1) : 'transparent',
        borderBottomWidth: last || danger ? 0 : 1,
        borderBottomColor: s.divider,
        marginVertical: danger ? 1 : 0,
      }}
    >
      <T v="titleSmall" mono w={800} color={tint ?? s.onSurfaceVariant} style={{ width: 34 }}>
        {row.position}
      </T>
      <View style={{ flex: 1, minWidth: 0 }}>
        <T v="bodyLarge" w={700} numberOfLines={1}>
          {row.displayName}
        </T>
        <T v="labelMedium" color={tint ?? s.onSurfaceVariant} numberOfLines={1}>
          {danger ? (row.final ? 'Eliminated' : 'Danger zone') : row.teamName || 'FPL team'}
        </T>
      </View>
      <T v="bodyMedium" mono color={s.onSurfaceVariant} style={{ width: 36, textAlign: 'right' }}>
        {row.captainPoints}
      </T>
      <T v="titleMedium" mono w={800} color={tint ?? s.onSurface} style={{ width: 46, textAlign: 'right' }}>
        {row.points}
      </T>
    </View>
  );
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
    ['emoji_events_rounded', 'The last manager standing takes the whole prize pool.'],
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
