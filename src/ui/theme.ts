import { useColorScheme } from 'react-native';
import { create } from 'zustand';

export type ThemePref = 'system' | 'light' | 'dark';

export const useThemePref = create<{ pref: ThemePref; setPref: (p: ThemePref) => void }>((set) => ({
  pref: 'system',
  setPref: (pref) => set({ pref }),
}));

const light = {
  dark: false,
  bg: '#F4F6F5',
  card: '#FFFFFF',
  text: '#0F1A17',
  muted: '#5F6F6A',
  border: '#E1E7E4',
  primary: '#0F766E',
  primaryText: '#FFFFFF',
  primarySoft: '#DDF3EF',
  income: '#15803D',
  expense: '#B91C1C',
  transfer: '#1D4ED8',
  warn: '#B45309',
  warnSoft: '#FEF3C7',
  danger: '#B91C1C',
  input: '#F8FAF9',
  gold: '#B8860B',
};

const dark: typeof light = {
  dark: true,
  bg: '#0B1211',
  card: '#141E1C',
  text: '#E8F0EE',
  muted: '#93A6A0',
  border: '#23312E',
  primary: '#2DD4BF',
  primaryText: '#042F2A',
  primarySoft: '#123A35',
  income: '#4ADE80',
  expense: '#F87171',
  transfer: '#93C5FD',
  warn: '#FBBF24',
  warnSoft: '#3A2E0B',
  danger: '#F87171',
  input: '#0F1816',
  gold: '#E0B84A',
};

export type Colors = typeof light;

export function useColors(): Colors {
  const pref = useThemePref((s) => s.pref);
  const sys = useColorScheme();
  const isDark = pref === 'dark' || (pref === 'system' && sys === 'dark');
  return isDark ? dark : light;
}

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 };
export const radius = { sm: 8, md: 12, lg: 18 };
