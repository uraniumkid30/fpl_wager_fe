import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, ScrollView, ScrollViewInstance, View, useWindowDimensions } from 'react-native';

import { Rumble, RumbleTableFilter, RumbleTablePage, RumbleTableRow } from '@/domain/models';
import { invalidate, keys, useRumble, useRumbleTable } from '@/state/queries';
import { AppSpacing, Brand, alpha, useScheme } from '@/theme/theme';
import { FilledButton, IconButton, TextButton } from '@/ui/Buttons';
import { Icon } from '@/ui/Icon';
import { SegmentedButton, TextField } from '@/ui/Inputs';
import { AppBar, MaxWidth, RefreshScroll, Scaffold } from '@/ui/Scaffold';
import { T } from '@/ui/Text';
import { openSheet } from '@/ui/overlay';
import { ErrorState, GradientPanel, Loading } from '@/ui/widgets';
import { Avatar, GOLD, StatusChip, rumbleTheme, useStatusChip } from './parts';

const PAGE_SIZE = 20;

type Period = { kind: 'none' } | { kind: 'gameweek'; from: number; to: number } | { kind: 'date'; from: string; to: string };
type Status = '' | 'alive' | 'eliminated';

/**
 * The Royal Rumble's league table: every manager, 20 to a page, with search,
 * a standing/out filter and a gameweek or date filter (one or a range).
 * Swipe the table left or right to turn the page.
 */
export function LeagueTableScreen() {
  const s = useScheme();
  const rumbleQuery = useRumble();
  const rumble = rumbleQuery.data?.rumble ?? null;
  const me = rumbleQuery.data?.me ?? null;

  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<Status>('');
  const [period, setPeriod] = useState<Period>({ kind: 'none' });
  const [page, setPage] = useState(1);

  // Search as the manager types, without a request per letter.
  useEffect(() => {
    const id = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(id);
  }, [text]);
  useEffect(() => setPage(1), [q, status, period]);
  // A new page starts at its first row.
  const scroll = useRef<ScrollViewInstance | null>(null);
  const firstLoad = useRef(true);
  useEffect(() => {
    if (firstLoad.current) {
      firstLoad.current = false;
      return;
    }
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [page, q, status, period]);

  const filter: RumbleTableFilter = {
    page,
    q: q || undefined,
    status,
    ...(period.kind === 'gameweek' ? { fromGameweek: period.from, toGameweek: period.to } : null),
    ...(period.kind === 'date' ? { fromDate: period.from, toDate: period.to } : null),
  };
  const table = useRumbleTable(filter);
  const data = table.data;
  const pages = data?.pages ?? 0;
  const filtered = !!q || !!status || period.kind !== 'none';
  const myPage = !filtered && me && me.position > 0 ? Math.ceil(me.position / PAGE_SIZE) : 0;

  const pickGameweeks = async () => {
    if (!rumble) return;
    const picked = await openSheet<Period>((close) => <GameweekSheet rumble={rumble} current={period} close={close} />);
    if (picked) setPeriod(picked);
  };
  const pickDates = async () => {
    const picked = await openSheet<Period>((close) => <DateSheet current={period} close={close} />);
    if (picked) setPeriod(picked);
  };

  return (
    <Scaffold appBar={<AppBar title="League table" />}>
      <RefreshScroll
        ref={scroll}
        onRefresh={() => invalidate(keys.rumble)}
        contentContainerStyle={{ padding: AppSpacing.md, paddingBottom: 40 }}
        stickyHeaderIndices={[0]}
      >
        <View style={{ backgroundColor: s.scaffold, paddingBottom: 8 }}>
          <MaxWidth width={760}>
            <TextField
              value={text}
              onChangeText={setText}
              hint="Search manager or FPL team"
              prefixIcon="search"
              dense
              hideErrorText
              autoCapitalize="none"
              returnKeyType="search"
              maxLength={80}
              suffix={text ? <IconButton icon="close" tooltip="Clear search" onPress={() => setText('')} /> : undefined}
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingTop: 10 }}>
              <Chip label="All" on={status === ''} onPress={() => setStatus('')} />
              <Chip label="Standing" icon="favorite_rounded" on={status === 'alive'} onPress={() => setStatus('alive')} />
              <Chip label="Out" icon="close_rounded" on={status === 'eliminated'} onPress={() => setStatus('eliminated')} />
              <View style={{ width: 1, backgroundColor: s.outline, marginHorizontal: 2, opacity: 0.6 }} />
              <Chip
                label={period.kind === 'gameweek' ? gameweekLabel(period.from, period.to) : 'Gameweek'}
                icon="calendar_view_week"
                on={period.kind === 'gameweek'}
                onPress={pickGameweeks}
                onClear={period.kind === 'gameweek' ? () => setPeriod({ kind: 'none' }) : undefined}
              />
              <Chip
                label={period.kind === 'date' ? dateRangeLabel(period.from, period.to) : 'Date'}
                icon="date_range"
                on={period.kind === 'date'}
                onPress={pickDates}
                onClear={period.kind === 'date' ? () => setPeriod({ kind: 'none' }) : undefined}
              />
            </ScrollView>
          </MaxWidth>
        </View>

        <MaxWidth width={760}>
          {data ? (
            <Summary data={data} period={period} rumble={rumble} />
          ) : null}
          {table.isError && !data ? (
            <ErrorState error={table.error} onRetry={() => table.refetch()} />
          ) : !data ? (
            <Loading style={{ paddingVertical: 60 }} />
          ) : (
            <>
              <Swipeable page={page} pages={pages} onPage={setPage} dim={table.isPlaceholderData}>
                <Table data={data} period={period} open={rumble?.status === 'open'} />
              </Swipeable>
              {pages > 1 ? <Pager page={page} pages={pages} onPage={setPage} /> : null}
              {pages > 1 ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 6 }}>
                  <Icon name="swipe" size={15} color={s.onSurfaceVariant} />
                  <T v="labelSmall" color={s.onSurfaceVariant}>
                    Swipe the table to turn the page
                  </T>
                </View>
              ) : null}
              {myPage > 0 && myPage !== page ? (
                <View style={{ marginTop: 14 }}>
                  <FilledButton label={`Jump to me · ${ordinal(me!.position)}`} icon="my_location" tonal onPress={() => setPage(myPage)} />
                </View>
              ) : null}
            </>
          )}
        </MaxWidth>
      </RefreshScroll>
    </Scaffold>
  );
}

// ---------------------------------------------------------------- summary and table

function Summary({ data, period, rumble }: { data: RumbleTablePage; period: Period; rumble: Rumble | null }) {
  const s = useScheme();
  const first = (data.page - 1) * PAGE_SIZE + 1;
  const last = first + data.items.length - 1;
  let scope = '';
  if (data.fromGameweek) {
    scope = gameweekLabel(data.fromGameweek, data.toGameweek ?? data.fromGameweek);
    if (period.kind === 'date') scope = `${scope} (deadlines in those dates)`;
    const live = rumble && rumble.rounds.find((r) => r.gameweek === data.toGameweek && !r.final);
    if (live) scope = `${scope} · live`;
  }
  return (
    <View style={{ marginTop: 6, marginBottom: 10 }}>
      <T v="labelLarge" w={700} color={s.onSurfaceVariant}>
        {data.total === 0
          ? 'No managers'
          : `${data.items.length ? `${grouped(first)}–${grouped(last)} of ` : ''}${grouped(data.total)} ${data.total === 1 ? 'manager' : 'managers'}`}
        {scope ? ` · ${scope}` : ''}
      </T>
      {data.note ? (
        <T v="bodyMedium" color={s.onSurfaceVariant} style={{ marginTop: 4 }}>
          {data.note}
        </T>
      ) : null}
    </View>
  );
}

function Table({ data, period, open }: { data: RumbleTablePage; period: Period; open: boolean }) {
  const s = useScheme();
  const ranged = data.fromGameweek != null;
  const single = ranged && data.fromGameweek === data.toGameweek;
  if (data.items.length === 0) {
    return (
      <GradientPanel>
        <View style={{ alignItems: 'center', paddingVertical: 18, gap: 8 }}>
          <Icon name="search" size={28} color={s.onSurfaceVariant} />
          <T v="bodyMedium" color={s.onSurfaceVariant} center>
            {period.kind !== 'none' || data.note ? 'Nobody played in that period with these filters.' : 'No manager matches that search.'}
          </T>
        </View>
      </GradientPanel>
    );
  }
  return (
    <GradientPanel padding={6}>
      <Header ranged={ranged} single={single} />
      {data.items.map((row, index) => (
        <Row key={row.userId} row={row} ranged={ranged} single={single} open={open} last={index === data.items.length - 1} />
      ))}
    </GradientPanel>
  );
}

function Header({ ranged, single }: { ranged: boolean; single: boolean }) {
  const s = useScheme();
  const cell = (text: string, width?: number, align: 'left' | 'right' = 'right') => (
    <T v="labelSmall" w={700} color={s.onSurfaceVariant} style={{ width, flex: width ? undefined : 1, textAlign: align, letterSpacing: 0.6 }}>
      {text}
    </T>
  );
  return (
    <View style={{ flexDirection: 'row', paddingHorizontal: 10, paddingTop: 8, paddingBottom: 6 }}>
      {cell('#', 52, 'left')}
      {cell('MANAGER', undefined, 'left')}
      {single ? cell('C', 34) : null}
      {ranged ? cell('PTS', 50) : cell('STATUS', 70)}
    </View>
  );
}

function Row({ row, ranged, single, open, last }: { row: RumbleTableRow; ranged: boolean; single: boolean; open: boolean; last: boolean }) {
  const s = useScheme();
  const chip = useStatusChip(row, open);
  const out = row.status === 'eliminated';
  const danger = row.inDanger;
  const tint = danger ? Brand.redCardPink : row.status === 'winner' ? GOLD : undefined;
  const mine = row.isMe;
  let sub = row.teamName || 'FPL team';
  if (ranged) sub += out ? ` · out GW${row.eliminatedGameweek}` : '';
  else if (row.lastPoints != null) sub += ` · ${row.lastPoints} pts GW${row.lastGameweek}`;
  if (danger) sub = 'Danger zone';
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 10,
        borderRadius: danger || mine ? 12 : 0,
        backgroundColor: danger ? alpha(Brand.redCardPink, 0.1) : mine ? alpha(rumbleTheme.accent, 0.12) : 'transparent',
        borderWidth: mine ? 1 : 0,
        borderColor: mine ? alpha(rumbleTheme.accent, 0.6) : 'transparent',
        borderBottomWidth: mine ? 1 : last || danger ? 0 : 1,
        borderBottomColor: mine ? alpha(rumbleTheme.accent, 0.6) : s.divider,
        marginVertical: danger || mine ? 1 : 0,
        opacity: out && !ranged ? 0.62 : 1,
      }}
    >
      {open ? (
        <View style={{ width: 52 }}>
          <Avatar name={row.displayName} size={32} />
        </View>
      ) : (
        <T v="titleSmall" mono w={800} color={tint ?? s.onSurfaceVariant} style={{ width: 52 }} numberOfLines={1}>
          {grouped(row.position)}
        </T>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <T v="bodyLarge" w={700} numberOfLines={1} style={{ flexShrink: 1 }}>
            {row.displayName}
          </T>
          {mine ? (
            <View style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, backgroundColor: rumbleTheme.accent }}>
              <T v="labelSmall" w={800} color={Brand.midnight}>
                YOU
              </T>
            </View>
          ) : null}
        </View>
        <T v="labelMedium" color={tint ?? s.onSurfaceVariant} numberOfLines={1}>
          {sub}
        </T>
      </View>
      {single ? (
        <T v="bodyMedium" mono color={s.onSurfaceVariant} style={{ width: 34, textAlign: 'right' }}>
          {row.captainPoints ?? '–'}
        </T>
      ) : null}
      {ranged ? (
        <T v="titleMedium" mono w={800} color={tint ?? s.onSurface} style={{ width: 50, textAlign: 'right' }}>
          {row.points ?? '–'}
        </T>
      ) : (
        <View style={{ flexShrink: 0, alignItems: 'flex-end' }}>
          <StatusChip {...chip} />
        </View>
      )}
    </View>
  );
}

// ---------------------------------------------------------------- paging

/** Follows a horizontal drag and turns the page when it is let go far enough. */
function Swipeable({ page, pages, onPage, dim, children }: { page: number; pages: number; onPage: (p: number) => void; dim: boolean; children: React.ReactNode }) {
  const { width } = useWindowDimensions();
  const x = useRef(new Animated.Value(0)).current;
  const state = useRef({ page, pages, onPage, width });
  state.current = { page, pages, onPage, width };

  const responder = useMemo(() => {
    const back = () => Animated.spring(x, { toValue: 0, useNativeDriver: false, bounciness: 6 }).start();
    const turn = (dir: 1 | -1) => {
      const { page: p, pages: n, onPage: set, width: w } = state.current;
      const next = p + dir;
      if (next < 1 || next > n) return back();
      Animated.timing(x, { toValue: -dir * w * 0.6, duration: 140, useNativeDriver: false }).start(() => {
        set(next);
        x.setValue(dir * w * 0.35);
        Animated.spring(x, { toValue: 0, useNativeDriver: false, bounciness: 4 }).start();
      });
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 14 && Math.abs(g.dx) > Math.abs(g.dy) * 1.8,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => {
        const { page: p, pages: n } = state.current;
        const atEdge = (g.dx > 0 && p <= 1) || (g.dx < 0 && p >= n);
        x.setValue(atEdge ? g.dx * 0.25 : g.dx);
      },
      onPanResponderRelease: (_, g) => {
        if (g.dx < -70 || (g.vx < -0.6 && g.dx < -20)) turn(1);
        else if (g.dx > 70 || (g.vx > 0.6 && g.dx > 20)) turn(-1);
        else back();
      },
      onPanResponderTerminate: back,
    });
  }, [x]);

  return (
    <Animated.View
      {...responder.panHandlers}
      style={{
        transform: [{ translateX: x }],
        opacity: dim ? 0.55 : x.interpolate({ inputRange: [-width, 0, width], outputRange: [0.3, 1, 0.3], extrapolate: 'clamp' }),
      }}
    >
      {children}
    </Animated.View>
  );
}

function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  const s = useScheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 12, gap: 2 }}>
      <IconButton icon="first_page" tooltip="First page" onPress={page > 1 ? () => onPage(1) : null} />
      <IconButton icon="chevron_left" tooltip="Previous page" onPress={page > 1 ? () => onPage(page - 1) : null} />
      <View style={{ minWidth: 130, alignItems: 'center', paddingHorizontal: 8 }}>
        <T v="labelLarge" w={700}>
          Page{' '}
          <T v="labelLarge" mono w={800}>
            {grouped(page)}
          </T>{' '}
          <T v="labelLarge" color={s.onSurfaceVariant}>
            of {grouped(pages)}
          </T>
        </T>
      </View>
      <IconButton icon="chevron_right" tooltip="Next page" onPress={page < pages ? () => onPage(page + 1) : null} />
      <IconButton icon="last_page" tooltip="Last page" onPress={page < pages ? () => onPage(pages) : null} />
    </View>
  );
}

// ---------------------------------------------------------------- filter chips and sheets

function Chip({ label, icon, on, onPress, onClear }: { label: string; icon?: string; on: boolean; onPress: () => void; onClear?: () => void }) {
  const s = useScheme();
  const fg = on ? s.onPrimaryContainer : s.onSurface;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      style={{
        height: 36,
        paddingLeft: icon ? 10 : 14,
        paddingRight: onClear ? 4 : 14,
        borderRadius: 999,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: on ? s.primaryContainer : 'transparent',
        borderWidth: 1,
        borderColor: on ? s.primaryContainer : s.outline,
      }}
    >
      {icon ? <Icon name={icon} size={16} color={fg} /> : null}
      <T v="labelLarge" w={700} color={fg} numberOfLines={1}>
        {label}
      </T>
      {onClear ? (
        <Pressable onPress={onClear} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Clear ${label}`} style={{ padding: 4 }}>
          <Icon name="close" size={16} color={fg} />
        </Pressable>
      ) : null}
    </Pressable>
  );
}

function SheetFrame({ title, children, onApply, onClear, canApply }: { title: string; children: React.ReactNode; onApply: () => void; onClear: () => void; canApply: boolean }) {
  return (
    <View style={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: 18 }}>
      <T v="titleLarge" w={800} style={{ marginBottom: 12 }}>
        {title}
      </T>
      {children}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16 }}>
        <TextButton label="Clear" onPress={onClear} />
        <View style={{ flex: 1 }}>
          <FilledButton label="Show managers" onPress={canApply ? onApply : null} height={48} />
        </View>
      </View>
    </View>
  );
}

function GameweekSheet({ rumble, current, close }: { rumble: Rumble; current: Period; close: (p?: Period) => void }) {
  const s = useScheme();
  const start = rumble.startGameweek;
  const end = rumble.endGameweek;
  const [range, setRange] = useState(current.kind === 'gameweek' && current.from !== current.to);
  const [from, setFrom] = useState(current.kind === 'gameweek' ? current.from : 0);
  const [to, setTo] = useState(current.kind === 'gameweek' ? current.to : 0);
  const pick = (gw: number) => {
    if (!range) {
      setFrom(gw);
      setTo(gw);
    } else if (!from || (from && to && from !== to) || gw < from) {
      setFrom(gw);
      setTo(gw);
    } else {
      setTo(gw);
    }
  };
  const played = new Set(rumble.rounds.map((r) => r.gameweek));
  const gws = Array.from({ length: Math.max(0, end - start + 1) }, (_, i) => start + i);
  return (
    <SheetFrame title="Filter by gameweek" canApply={from > 0} onClear={() => close({ kind: 'none' })} onApply={() => close({ kind: 'gameweek', from, to: to || from })}>
      <SegmentedButton
        segments={[
          { value: 'one', label: 'One gameweek' },
          { value: 'range', label: 'Range' },
        ]}
        selected={range ? 'range' : 'one'}
        onChange={(v) => {
          setRange(v === 'range');
          setTo(from);
        }}
      />
      <T v="bodyMedium" color={s.onSurfaceVariant} style={{ marginVertical: 10 }}>
        {from ? (range ? (from === to ? `From GW${from}: now tap the last gameweek.` : gameweekLabel(from, to)) : `GW${from}`) : range ? 'Tap the first and last gameweek.' : 'Tap a gameweek.'}
      </T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {gws.map((gw) => {
          const on = from > 0 && gw >= from && gw <= (to || from);
          const edge = gw === from || gw === to;
          return (
            <Pressable
              key={gw}
              onPress={() => pick(gw)}
              accessibilityRole="button"
              accessibilityLabel={`Gameweek ${gw}`}
              accessibilityState={{ selected: on }}
              style={{
                width: 50,
                height: 40,
                borderRadius: 10,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: edge && on ? rumbleTheme.colors[1] : on ? alpha(rumbleTheme.colors[1], 0.25) : 'transparent',
                borderWidth: 1,
                borderColor: on ? rumbleTheme.colors[1] : s.outline,
                opacity: played.has(gw) || on ? 1 : 0.55,
              }}
            >
              <T v="labelLarge" mono w={800} color={edge && on ? Brand.white : s.onSurface}>
                {gw}
              </T>
            </Pressable>
          );
        })}
      </View>
    </SheetFrame>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function DateSheet({ current, close }: { current: Period; close: (p?: Period) => void }) {
  const s = useScheme();
  const today = ymd(new Date());
  const [range, setRange] = useState(current.kind === 'date' && current.from !== current.to);
  const [from, setFrom] = useState(current.kind === 'date' ? current.from : '');
  const [to, setTo] = useState(current.kind === 'date' ? current.to : '');
  const initial = parseYmd(from || today);
  const [month, setMonth] = useState({ y: initial.getFullYear(), m: initial.getMonth() });

  const pick = (day: string) => {
    if (!range || !from || (from && to && from !== to) || day < from) {
      setFrom(day);
      setTo(day);
    } else {
      setTo(day);
    }
  };
  const shift = (n: number) => setMonth(({ y, m }) => ({ y: m + n < 0 ? y - 1 : m + n > 11 ? y + 1 : y, m: (m + n + 12) % 12 }));

  // Monday-first grid for the month.
  const firstDay = new Date(month.y, month.m, 1);
  const lead = (firstDay.getDay() + 6) % 7;
  const days = new Date(month.y, month.m + 1, 0).getDate();
  const cells: (string | null)[] = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => ymd(new Date(month.y, month.m, i + 1)))];
  while (cells.length % 7) cells.push(null);

  return (
    <SheetFrame title="Filter by date" canApply={!!from} onClear={() => close({ kind: 'none' })} onApply={() => close({ kind: 'date', from, to: to || from })}>
      <SegmentedButton
        segments={[
          { value: 'one', label: 'One day' },
          { value: 'range', label: 'Date range' },
        ]}
        selected={range ? 'range' : 'one'}
        onChange={(v) => {
          setRange(v === 'range');
          setTo(from);
        }}
      />
      <T v="bodyMedium" color={s.onSurfaceVariant} style={{ marginTop: 10 }}>
        {from ? (range && from === to ? `From ${dateLabel(from)}: now tap the last day.` : dateRangeLabel(from, to || from)) : range ? 'Tap the first and last day.' : 'Tap a day.'}
      </T>
      <T v="bodySmall" color={s.onSurfaceVariant} style={{ marginBottom: 8 }}>
        Shows the gameweeks whose deadline falls on those days.
      </T>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
        <IconButton icon="chevron_left" tooltip="Previous month" onPress={() => shift(-1)} />
        <T v="titleMedium" w={800}>
          {MONTHS_LONG[month.m]} {month.y}
        </T>
        <IconButton icon="chevron_right" tooltip="Next month" onPress={() => shift(1)} />
      </View>
      <View style={{ flexDirection: 'row' }}>
        {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
          <T key={i} v="labelSmall" w={700} color={s.onSurfaceVariant} center style={{ flex: 1 }}>
            {d}
          </T>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 4 }}>
        {cells.map((day, i) => {
          if (!day) return <View key={`e${i}`} style={{ width: `${100 / 7}%`, height: 40 }} />;
          const end = to || from;
          const on = !!from && day >= from && day <= end;
          const edge = day === from || day === end;
          return (
            <View key={day} style={{ width: `${100 / 7}%`, height: 40, padding: 2 }}>
              <Pressable
                onPress={() => pick(day)}
                accessibilityRole="button"
                accessibilityLabel={dateLabel(day)}
                accessibilityState={{ selected: on }}
                style={{
                  flex: 1,
                  borderRadius: 10,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: edge && on ? rumbleTheme.colors[1] : on ? alpha(rumbleTheme.colors[1], 0.22) : 'transparent',
                  borderWidth: day === today ? 1 : 0,
                  borderColor: s.outline,
                }}
              >
                <T v="labelLarge" mono w={edge && on ? 800 : 600} color={edge && on ? Brand.white : s.onSurface}>
                  {Number(day.slice(8))}
                </T>
              </Pressable>
            </View>
          );
        })}
      </View>
    </SheetFrame>
  );
}

// ---------------------------------------------------------------- helpers

const pad = (n: number) => String(n).padStart(2, '0');
function ymd(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function parseYmd(v: string) {
  const [y, m, d] = v.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
function dateLabel(v: string) {
  const d = parseYmd(v);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
function dateRangeLabel(from: string, to: string) {
  if (from === to) return dateLabel(from);
  const a = parseYmd(from);
  const b = parseYmd(to);
  const left = a.getFullYear() === b.getFullYear() ? `${a.getDate()} ${MONTHS[a.getMonth()]}` : dateLabel(from);
  return `${left} – ${dateLabel(to)}`;
}
function gameweekLabel(from: number, to: number) {
  return from === to ? `GW${from}` : `GW${from}–${to}`;
}
/** 12345 → "12,345" (Intl is not on every Android engine). */
function grouped(n: number) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
function ordinal(n: number) {
  const tail = n % 100;
  const suffix = tail >= 11 && tail <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${grouped(n)}${suffix}`;
}
