import { useSyncExternalStore } from 'react';
import { state } from './app-bridge';

export const useAppState = () => useSyncExternalStore(state.subscribe, state.get);
