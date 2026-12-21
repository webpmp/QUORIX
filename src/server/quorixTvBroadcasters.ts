export type BroadcasterCategory =
  | 'financial_news'
  | 'markets_tv'
  | 'business_press'
  | 'exchange_research';

export type BroadcasterRegion = 'US' | 'UK' | 'CA' | 'IN' | 'GLOBAL';

export interface BroadcasterConfig {
  id: string;
  name: string;
  handle: string;
  channelUrl: string;
  channelId: string;
  category: BroadcasterCategory;
  enabled: boolean;
  liveEligible: boolean;
  priority: number;
  region: BroadcasterRegion;
}

/**
 * Centrally managed registry of verified, established financial news broadcasters.
 * Only channels with verified official YouTube channel IDs are permitted.
 */
export const QUORIX_TV_BROADCASTERS: BroadcasterConfig[] = [
  {
    id: 'bloomberg',
    name: 'Bloomberg Television',
    handle: 'markets',
    channelUrl: 'https://www.youtube.com/@markets',
    channelId: 'UCIALMKvObZNtJ6AmdCLP7Lg',
    category: 'markets_tv',
    enabled: true,
    liveEligible: true,
    priority: 100,
    region: 'GLOBAL',
  },
  {
    id: 'cnbc-television',
    name: 'CNBC Television',
    handle: 'CNBCtelevision',
    channelUrl: 'https://www.youtube.com/channel/UCrp_UI8XtuYfpiqluWLD7Lw',
    channelId: 'UCrp_UI8XtuYfpiqluWLD7Lw',
    category: 'markets_tv',
    enabled: true,
    liveEligible: true,
    priority: 98,
    region: 'US',
  },
  {
    id: 'reuters',
    name: 'Reuters',
    handle: 'Reuters',
    channelUrl: 'https://www.youtube.com/@Reuters',
    channelId: 'UChqUTb7kYRX8-EiaN3XFrSQ',
    category: 'financial_news',
    enabled: true,
    liveEligible: true,
    priority: 96,
    region: 'GLOBAL',
  },
  {
    id: 'yahoo-finance',
    name: 'Yahoo Finance',
    handle: 'YahooFinance',
    channelUrl: 'https://www.youtube.com/@YahooFinance',
    channelId: 'UCEAZeUIeJs0IjQiqTCdVSIg',
    category: 'markets_tv',
    enabled: true,
    liveEligible: true,
    priority: 94,
    region: 'US',
  },
  {
    id: 'schwab-network',
    name: 'Schwab Network',
    handle: 'SchwabNetwork',
    channelUrl: 'https://www.youtube.com/@SchwabNetwork',
    channelId: 'UCqoSrYgusd8ZddtMoWhjHYA',
    category: 'markets_tv',
    enabled: true,
    liveEligible: true,
    priority: 92,
    region: 'US',
  },
  {
    id: 'fox-business',
    name: 'Fox Business',
    handle: 'FoxBusiness',
    channelUrl: 'https://www.youtube.com/channel/UCCXoCcu9Rp7NPbTzIvogpZg',
    channelId: 'UCCXoCcu9Rp7NPbTzIvogpZg',
    category: 'markets_tv',
    enabled: true,
    liveEligible: true,
    priority: 90,
    region: 'US',
  },
  {
    id: 'bnn-bloomberg',
    name: 'BNN Bloomberg',
    handle: 'BNNBloomberg',
    channelUrl: 'https://www.youtube.com/@BNNBloomberg',
    channelId: 'UC5aNPmKYwbudeNngDMTY3lw',
    category: 'markets_tv',
    enabled: true,
    liveEligible: true,
    priority: 88,
    region: 'CA',
  },
  {
    id: 'bloomberg-tech',
    name: 'Bloomberg Tech',
    handle: 'BloombergTechnology',
    channelUrl: 'https://www.youtube.com/channel/UCrM7B7SL_g1edFOnmj-SDKg',
    channelId: 'UCrM7B7SL_g1edFOnmj-SDKg',
    category: 'financial_news',
    enabled: true,
    liveEligible: true,
    priority: 86,
    region: 'GLOBAL',
  },
  {
    id: 'financial-times',
    name: 'Financial Times',
    handle: 'FinancialTimes',
    channelUrl: 'https://www.youtube.com/channel/UCoUxsWakJucWg46KW5RsvPw',
    channelId: 'UCoUxsWakJucWg46KW5RsvPw',
    category: 'business_press',
    enabled: true,
    liveEligible: true,
    priority: 85,
    region: 'UK',
  },
  {
    id: 'the-wall-street-journal',
    name: 'The Wall Street Journal',
    handle: 'wsj',
    channelUrl: 'https://www.youtube.com/channel/UCK7tptUDHh-RYDsdxO1-5QQ',
    channelId: 'UCK7tptUDHh-RYDsdxO1-5QQ',
    category: 'business_press',
    enabled: true,
    liveEligible: true,
    priority: 84,
    region: 'US',
  },
  {
    id: 'wsj-news',
    name: 'WSJ News',
    handle: 'WSJNews',
    channelUrl: 'https://www.youtube.com/channel/UCMliswJ7oukCeW35GSayhRA',
    channelId: 'UCMliswJ7oukCeW35GSayhRA',
    category: 'business_press',
    enabled: true,
    liveEligible: false,
    priority: 80,
    region: 'US',
  },
  {
    id: 'the-economist',
    name: 'The Economist',
    handle: 'TheEconomist',
    channelUrl: 'https://www.youtube.com/@TheEconomist',
    channelId: 'UC0p5jTq6Xx_DosDFxVXnWaQ',
    category: 'business_press',
    enabled: true,
    liveEligible: false,
    priority: 78,
    region: 'UK',
  },
  {
    id: 'investors-business-daily',
    name: "Investor's Business Daily",
    handle: 'InvestorsBusinessDaily',
    channelUrl: 'https://www.youtube.com/channel/UC5fZv7bPcF5j2RsfO-9OiLA',
    channelId: 'UC5fZv7bPcF5j2RsfO-9OiLA',
    category: 'business_press',
    enabled: true,
    liveEligible: false,
    priority: 76,
    region: 'US',
  },
  {
    id: 'cnbc-international',
    name: 'CNBC International',
    handle: 'CNBCi',
    channelUrl: 'https://www.youtube.com/channel/UCo7a6riBFJ3tkeHjvkXPn1g',
    channelId: 'UCo7a6riBFJ3tkeHjvkXPn1g',
    category: 'markets_tv',
    enabled: true,
    liveEligible: true,
    priority: 75,
    region: 'GLOBAL',
  },
  {
    id: 'cnbc-international-live',
    name: 'CNBC International Live',
    handle: 'CNBCInternationalLive',
    channelUrl: 'https://www.youtube.com/channel/UCF8HUTbUwPKh2Q-KpGOCVGw',
    channelId: 'UCF8HUTbUwPKh2Q-KpGOCVGw',
    category: 'markets_tv',
    enabled: true,
    liveEligible: true,
    priority: 74,
    region: 'GLOBAL',
  },
  {
    id: 'forbes',
    name: 'Forbes',
    handle: 'Forbes',
    channelUrl: 'https://www.youtube.com/@Forbes',
    channelId: 'UCmh7afBz-uWwOSSNTqUBAhg',
    category: 'business_press',
    enabled: true,
    liveEligible: true,
    priority: 72,
    region: 'US',
  },
  {
    id: 'barrons',
    name: "Barron's",
    handle: 'Barrons',
    channelUrl: 'https://www.youtube.com/channel/UCOfQuCs1g5_wjr3GPKKYSoA',
    channelId: 'UCOfQuCs1g5_wjr3GPKKYSoA',
    category: 'business_press',
    enabled: true,
    liveEligible: true,
    priority: 70,
    region: 'US',
  },
  {
    id: 'nyse',
    name: 'NYSE',
    handle: 'NYSEofficial',
    channelUrl: 'https://www.youtube.com/@NYSEofficial',
    channelId: 'UCG2B6emunc-8ACAChpHv0qQ',
    category: 'exchange_research',
    enabled: true,
    liveEligible: true,
    priority: 68,
    region: 'US',
  },
  {
    id: 'nasdaq',
    name: 'Nasdaq',
    handle: 'Nasdaq',
    channelUrl: 'https://www.youtube.com/channel/UCDhqADfY8S2N8BfrffZAc2w',
    channelId: 'UCDhqADfY8S2N8BfrffZAc2w',
    category: 'exchange_research',
    enabled: true,
    liveEligible: true,
    priority: 66,
    region: 'US',
  },
  {
    id: 'morningstar',
    name: 'Morningstar',
    handle: 'morningstar',
    channelUrl: 'https://www.youtube.com/@morningstar',
    channelId: 'UChub1tZZuWn9YYHJZZYTbMg',
    category: 'exchange_research',
    enabled: true,
    liveEligible: true,
    priority: 64,
    region: 'US',
  },
];

export function getEnabledBroadcasters(): BroadcasterConfig[] {
  return QUORIX_TV_BROADCASTERS.filter((b) => b.enabled).sort((a, b) => b.priority - a.priority);
}

export function getBroadcasterByChannelId(channelId: string): BroadcasterConfig | undefined {
  return QUORIX_TV_BROADCASTERS.find((b) => b.enabled && b.channelId === channelId);
}

export function isApprovedChannelId(channelId: string): boolean {
  return QUORIX_TV_BROADCASTERS.some((b) => b.enabled && b.channelId === channelId);
}
