import React, { createContext, useLayoutEffect, useState } from 'react';
import { Provider as JotaiProvider, createStore } from 'jotai';
import { activateDetailOrigin } from '../detail/book-detail-actions.js';
import { createServerOriginStore } from './server-origin-store.js';

export const shellStore = createStore();
export const ServerOriginStoreContext = createContext<ReturnType<typeof createStore> | null>(null);
export function ServerOriginStateProvider({ children }: { children: React.ReactNode }) {
  const [store] = useState(createServerOriginStore);
  useLayoutEffect(() => () => activateDetailOrigin(store, ''), [store]);
  return (
    <JotaiProvider store={store}>
      <ServerOriginStoreContext.Provider value={store}>
        {children}
      </ServerOriginStoreContext.Provider>
    </JotaiProvider>
  );
}
