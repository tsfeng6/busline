import type { Dispatch, SetStateAction } from 'react';
import type { ContestRegionId } from '../../components/GameLobby';
import { contests } from '../../utils/contestRules';
import type { GameMode } from '../../utils/offlineGame';

export interface GameLobbyState {
  gameDivision: 'contest' | 'simulation';
  contestRegion: ContestRegionId | null;
  contest: (typeof contests)[number];
  contestTags: string[];
  simulationMode: GameMode;
  simulationTags: string[];
  gameMode: GameMode | null;
  gameCity: string;
  gameProvince: string;
  gameCountyProvince: string;
}

export const initialGameLobbyState: GameLobbyState = {
  gameDivision: 'contest',
  contestRegion: null,
  contest: contests[0],
  contestTags: [],
  simulationMode: 'line',
  simulationTags: [],
  gameMode: null,
  gameCity: '北京市',
  gameProvince: '北京市',
  gameCountyProvince: '浙江省',
};

export type GameLobbyAction = {
  [K in keyof GameLobbyState]: {
    type: 'set';
    key: K;
    value: SetStateAction<GameLobbyState[K]>;
  };
}[keyof GameLobbyState];

export function gameLobbyReducer(state: GameLobbyState, action: GameLobbyAction): GameLobbyState {
  const prev = state[action.key];
  const next = typeof action.value === 'function'
    ? (action.value as (p: typeof prev) => typeof prev)(prev)
    : action.value;
  if (Object.is(prev, next)) return state;
  return { ...state, [action.key]: next };
}

export interface GameReviewState {
  reviewIndex: number;
  reviewShowBasemap: boolean;
  reviewShowStops: boolean;
  reviewAutoPlay: boolean;
  reviewNetworkStatus: string;
  reviewHoveredStop: string | null;
}

export const initialGameReviewState: GameReviewState = {
  reviewIndex: 0,
  reviewShowBasemap: true,
  reviewShowStops: true,
  reviewAutoPlay: false,
  reviewNetworkStatus: '',
  reviewHoveredStop: null,
};

export type GameReviewAction =
  | { type: 'reset' }
  | {
      [K in keyof GameReviewState]: {
        type: 'set';
        key: K;
        value: SetStateAction<GameReviewState[K]>;
      };
    }[keyof GameReviewState];

export function gameReviewReducer(state: GameReviewState, action: GameReviewAction): GameReviewState {
  if (action.type === 'reset') {
    return {
      ...state,
      reviewIndex: 0,
      reviewAutoPlay: false,
      reviewHoveredStop: null,
    };
  }
  const prev = state[action.key];
  const next = typeof action.value === 'function'
    ? (action.value as (p: typeof prev) => typeof prev)(prev)
    : action.value;
  if (Object.is(prev, next)) return state;
  return { ...state, [action.key]: next };
}

export function makeLobbySetter<K extends keyof GameLobbyState>(
  dispatch: Dispatch<GameLobbyAction>,
  key: K,
): Dispatch<SetStateAction<GameLobbyState[K]>> {
  return value => dispatch({ type: 'set', key, value } as GameLobbyAction);
}

export function makeReviewSetter<K extends keyof GameReviewState>(
  dispatch: Dispatch<GameReviewAction>,
  key: K,
): Dispatch<SetStateAction<GameReviewState[K]>> {
  return value => dispatch({ type: 'set', key, value } as GameReviewAction);
}
