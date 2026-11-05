import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient } from '@tanstack/react-query';
import { RouterProvider, createHashHistory, createRouter } from '@tanstack/react-router';
import { routeTree } from '../src/routeTree.gen';
import '../src/styles.css';

/** Versi HTML satu file: tanpa server, rute lewat hash, data selalu lokal di browser ini. */
const router = createRouter({ routeTree, history: createHashHistory(), context: { queryClient: new QueryClient() } });
createRoot(document.getElementById('root')!).render(<StrictMode><RouterProvider router={router} /></StrictMode>);
