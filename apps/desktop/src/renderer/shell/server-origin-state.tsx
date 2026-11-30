import React, { createContext, useState } from 'react';
import { Provider as JotaiProvider, createStore } from 'jotai';
import { createServerOriginStore } from './server-origin-store.js';

export const shellStore = createStore();
export const ServerOriginStoreContext = createContext<ReturnType<typeof createStore> | null>(null);
export function ServerOriginStateProvider({ children }: { children: React.ReactNode }) {
  const [store] = useState(createServerOriginStore);
  return <JotaiProvider store={store}>
    <ServerOriginStoreContext.Provider value={store}>
      {children}
    </ServerOriginStoreContext.Provider>
  </JotaiProvider>;
}
