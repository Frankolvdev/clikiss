import type {Gem} from '../shared/gems';
export type Profile = {
  id: string;
  name: string;
  age: number;
  location: string;
  distance: number | null;
  gender: string;
  bio: string;
  interests: string[];
  image: string;
  online: boolean;
  reciprocal: boolean;
  adventureAvailable?: boolean;
  gem?:Gem|null;
  vipLevel?:'none'|'vip'|'vip-plus';
  vipMembershipLevel?:'none'|'vip'|'vip-plus';
  customizationTheme?:'rose'|'gold'|'violet'|'ocean'|null;
  visibilitySource?:'free'|'vip'|'vip-plus'|'featured';
  isTest?: boolean;
  avatarVideo?:string;
  discoveryImage?:string;
  hasDiscoveryPhoto?:boolean;
};

export type Message = { id: string; text: string; fromMe: boolean; time: string; createdAt?: string; readAt?:string|null };

export const emptyCurrentUser = {
  customizationTheme:null as Profile['customizationTheme'],
  gem:null as Gem|null,
  adventureAvailable: false,
  name: "", age: 18, location: "", gender: "Prefiero no decirlo",
  bio: "", interests: [] as string[],
};
