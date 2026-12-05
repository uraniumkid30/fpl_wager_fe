import React from 'react';
import { View } from 'react-native';

import { RumbleTableRow } from '@/domain/models';
import { campaignThemes } from '@/features/campaigns/themes';
import { alpha, useScheme } from '@/theme/theme';
import { Icon } from '@/ui/Icon';
import { T } from '@/ui/Text';

export const rumbleTheme = campaignThemes.rumble;
export const GOLD = '#F5A524';

/** Initials in a circle, for managers before the table has positions. */
export function Avatar({ name, size = 34 }: { name: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        marginRight: 10,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: alpha(rumbleTheme.colors[0], 0.14),
      }}
    >
      <T v="labelLarge" w={800} color={rumbleTheme.colors[0]}>
        {initials || '?'}
      </T>
    </View>
  );
}

export function StatusChip({ label, color, icon }: { label: string; color: string; icon: string }) {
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

/** The chip for a manager's state in the Rumble. */
export function useStatusChip(row: Pick<RumbleTableRow, 'status' | 'eliminatedGameweek'>, open: boolean) {
  const s = useScheme();
  if (row.status === 'winner') return { label: 'Winner', color: GOLD, icon: 'emoji_events_rounded' };
  if (row.status === 'eliminated') return { label: `Out · GW${row.eliminatedGameweek}`, color: s.error, icon: 'close_rounded' };
  return { label: open ? 'In' : 'Standing', color: s.positive, icon: 'favorite_rounded' };
}
