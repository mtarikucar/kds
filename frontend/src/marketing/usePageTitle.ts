import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { publicPage } from './publicPages';

/** Puts the listed title of the open public page on the browser tab. */
export function usePageTitle() {
  const title = publicPage(useLocation().pathname)?.title;
  useEffect(() => {
    if (title) document.title = title;
  }, [title]);
}
