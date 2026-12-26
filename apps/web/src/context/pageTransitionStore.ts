import { createContext, useContext } from 'react';

export interface PageTransitionContextValue {
  navigateWithTransition: (to: string) => void;
  isTransitioning: boolean;
}

export const PageTransitionContext = createContext<PageTransitionContextValue>({
  navigateWithTransition: () => {},
  isTransitioning: false
});

export const usePageTransition = (): PageTransitionContextValue =>
  useContext(PageTransitionContext);
