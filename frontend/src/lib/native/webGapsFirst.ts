// Its own file, so that it runs before the imports that follow it in main.tsx.
import { isNativeApp } from './platform';
import { fillOldBrowserGaps, fillWebGaps } from './webGaps';

fillOldBrowserGaps();
if (isNativeApp()) fillWebGaps();
