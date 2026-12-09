import { useColorScheme } from 'react-native';

/** Sea Scroll's paper-and-ink palette. Every colour on screen comes from here. */
const light = {
  paper: '#FBF5E8',
  card: '#FFFDF7',
  ink: '#2B2420',
  inkSoft: '#6B5E52',
  line: '#2B2420',
  sea: '#8EC5D6',
  seaDeep: '#3F87A0',
  sand: '#F3E3BF',
  sun: '#F2B33D',
  coral: '#E86A5C',
  leaf: '#7DB36B',
  lilac: '#B9A6E3',
  ai: '#7A6BD1',
  shadow: '#2B2420',
  onAccent: '#2B2420',
};

const dark: typeof light = {
  paper: '#1C1A17',
  card: '#27231F',
  ink: '#F3EBDD',
  inkSoft: '#BBAE9C',
  line: '#F3EBDD',
  sea: '#2F6577',
  seaDeep: '#8EC5D6',
  sand: '#3A3227',
  sun: '#E9A92E',
  coral: '#F07B6D',
  leaf: '#8CC47A',
  lilac: '#9D8BD0',
  ai: '#A79AF0',
  shadow: '#000000',
  onAccent: '#1C1A17',
};

export type Palette = typeof light;

export function usePalette(): Palette {
  return useColorScheme() === 'dark' ? dark : light;
}

export const fonts = {
  hand: 'PatrickHand_400Regular',
  title: 'CaveatBrush_400Regular',
};

export const space = (n: number) => n * 4;
