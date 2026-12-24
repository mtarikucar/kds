import type { ReactNode } from 'react';
import LiveCorner, { useCorners } from '../../features/floor-plan/components/LiveCorner';
import { useIsPhone } from '../../features/floor-plan/useIsPhone';
import { useLiveSpot, type Spot } from '../../features/floor-plan/useLiveSpot';
import { PageActions, PageTitle } from './PageTitle';

interface Props {
  title: string;
  /** One line under the title. */
  summary?: ReactNode;
  actions?: ReactNode;
  /** The corner of the venue this page is about. */
  at: Spot;
}

const INSET = { phone: { left: 130 }, wide: { left: 380 } };

/**
 * The top of a page that belongs to a place in the venue: that corner of it,
 * alive, with the page's title on it. Without a venue to show it is the title
 * and the actions of any other page.
 */
export default function PageBand({ title, summary, actions, at }: Props) {
  const phone = useIsPhone();
  const spot = useLiveSpot(at);
  const { on, leave3d } = useCorners();
  if (!on || spot === null) {
    return (
      <>
        <PageTitle>{title}</PageTitle>
        {actions && <PageActions>{actions}</PageActions>}
        {summary && <div className="mb-3 text-sm text-slate-600">{summary}</div>}
      </>
    );
  }
  return (
    // Edge to edge, over the padding of the page (see <main> in Layout).
    <div data-stage="" className="-mx-3 -mt-3 mb-3 shrink-0 sm:-mx-4 md:-mx-6 md:mb-4">
      <LiveCorner
        at={at}
        onGone={leave3d}
        scale={phone ? 0.0165 : 0.0105}
        inset={phone ? INSET.phone : INSET.wide}
        className="h-[7.75rem] md:h-[8.5rem] [@media(min-height:850px)]:md:h-[10.5rem]"
      >
        <div className="flex h-full flex-col justify-between gap-2 px-4 py-3 md:px-6 md:py-4">
          <div>
            {phone ? <PageTitle>{title}</PageTitle> : <h1 className="text-[1.4rem] font-semibold leading-tight">{title}</h1>}
            {summary && <div className="mt-0.5 text-sm">{summary}</div>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </LiveCorner>
    </div>
  );
}
