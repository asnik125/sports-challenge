import type { Timestamp } from "firebase/firestore";

export type Role = "player" | "admin";

export type Profile = {
  id: string;
  displayName: string;
  email: string;
  role: Role;
};

export type League = {
  id: string;
  name: string;
  code: string;
  sport: string;
  active: boolean;
};

export type Team = {
  id: string;
  leagueId: string;
  name: string;
  abbreviation: string;
  logoUrl: string;
  active: boolean;
};

export type Season = {
  id: string;
  leagueId: string;
  name: string;
  year: number;
  active: boolean;
};

export type Round = {
  id: string;
  seasonId: string;
  leagueId: string;
  name: string;
  number: number;
  published: boolean;
};

export type Game = {
  id: string;
  leagueId: string;
  seasonId: string;
  roundId: string;
  awayTeamId: string;
  homeTeamId: string;
  awayScore: number | null;
  homeScore: number | null;
  status: "scheduled" | "final";
  startTime: Timestamp;
};

export type Pick = {
  id: string;
  userId: string;
  gameId: string;
  roundId: string;
  seasonId: string;
  selectedTeamId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
};
