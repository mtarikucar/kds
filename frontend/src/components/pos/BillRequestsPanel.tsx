import { X, Check, Receipt, MapPin, Clock, CreditCard, Banknote, Gift } from 'lucide-react';
import { useBillRequests, useAcknowledgeBillRequest, useCompleteBillRequest } from '../../features/orders/ordersApi';
import { BillRequest } from '../../types';
import Spinner from '../ui/Spinner';
import { useTranslation } from 'react-i18next';
import { rewardsHere } from '../../features/nativeApp/appPages';

interface BillRequestsPanelProps {
  isOpen: boolean;
  onClose: () => void;
}

const BillRequestsPanel = ({ isOpen, onClose }: BillRequestsPanelProps) => {
  const { t } = useTranslation('pos');
  const { data: billRequests = [], isLoading } = useBillRequests();
  const acknowledgeRequest = useAcknowledgeBillRequest();
  const completeRequest = useCompleteBillRequest();

  const handleAcknowledge = async (requestId: string) => {
    try {
      await acknowledgeRequest.mutateAsync(requestId);
    } catch (error) {
      // Error handled by mutation
    }
  };

  const handleComplete = async (requestId: string) => {
    try {
      await completeRequest.mutateAsync(requestId);
    } catch (error) {
      // Error handled by mutation
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'PENDING':
        return (
          <span className="px-2.5 py-1 text-xs font-semibold bg-amber-50 text-amber-700 rounded-chip ring-1 ring-inset ring-amber-200/60">
            {t('billRequests.pending')}
          </span>
        );
      case 'ACKNOWLEDGED':
        return (
          <span className="px-2.5 py-1 text-xs font-semibold bg-blue-50 text-blue-700 rounded-chip ring-1 ring-inset ring-blue-200/60">
            {t('billRequests.inProgress')}
          </span>
        );
      default:
        return null;
    }
  };

  if (!isOpen) return null;

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/40 z-40"
        onClick={onClose}
      />

      {/* Panel */}
      <div className="fixed right-0 top-0 bottom-0 w-full md:w-[500px] bg-white shadow-lg z-50 overflow-hidden flex flex-col">
        {/* Header */}
        <div className="border-b border-slate-200 px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div>
              <h2 className="text-lg font-heading font-semibold">{t('billRequests.title')}</h2>
              <p className="text-sm text-slate-600">{billRequests.length} {billRequests.length !== 1 ? t('billRequests.activeRequests') : t('billRequests.activeRequest')}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-4 bg-background">
          {isLoading ? (
            <div className="flex items-center justify-center h-64">
              <Spinner size="lg" />
            </div>
          ) : billRequests.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-64 text-slate-400">
              <Receipt className="h-8 w-8 mb-3 text-slate-400" aria-hidden />
              <p className="text-lg font-medium text-slate-500">{t('billRequests.noRequests')}</p>
              <p className="text-sm text-slate-400">{t('billRequests.allHandled')}</p>
            </div>
          ) : (
            <div className="space-y-4">
              {billRequests.map((request: BillRequest) => (
                <div
                  key={request.id}
                  className="overflow-hidden rounded-xl bg-white"
                >
                  {/* Request Header */}
                  <div className="border-b border-slate-100 px-5 py-4">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        {request.table ? (
                          <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                            <MapPin className="h-4 w-4" />
                            <span>{t('tableLabel')} {request.table.number}</span>
                            {request.table.section && (
                              <span className="text-sm text-slate-500">({request.table.section})</span>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                            <Receipt className="h-4 w-4" />
                            <span>{t('billRequests.tablelessOrder')}</span>
                          </div>
                        )}
                      </div>
                      {getStatusBadge(request.status)}
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-500">
                      <Clock className="h-3.5 w-3.5" />
                      <span>{new Date(request.createdAt).toLocaleString()}</span>
                    </div>
                  </div>

                  {/* Request Content */}
                  <div className="p-5">
                    <p className="text-sm text-slate-600 mb-3">
                      {t('billRequests.customerRequested')}
                    </p>

                    {request.paymentMethod === 'CARD' && (
                      <div className="mb-3 flex items-center gap-2 rounded-lg bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-800 ring-1 ring-inset ring-indigo-200/60">
                        <CreditCard className="h-4 w-4" />
                        {t('billRequests.bringCardTerminal')}
                      </div>
                    )}
                    {request.paymentMethod === 'CASH' && (
                      <div className="mb-3 flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-200/60">
                        <Banknote className="h-4 w-4" />
                        {t('billRequests.payingCash')}
                      </div>
                    )}

                    {request.paymentMethod === 'POINTS' && (
                      <div className="mb-3 rounded-lg bg-violet-50 px-3 py-2 text-sm text-violet-900 ring-1 ring-inset ring-violet-200/60">
                        <div className="flex items-center gap-2 font-semibold">
                          <Gift className="h-4 w-4" />
                          {t(rewardsHere() ? 'billRequests.payingPoints' : 'billRequests.closeOnComputer')}
                        </div>
                        {rewardsHere() && request.pointsCustomer && (
                          <div className="mt-1 text-xs">
                            {t('billRequests.pointsCustomer', {
                              name: request.pointsCustomer.name,
                              phone: request.pointsCustomer.phone ?? '',
                              points: request.pointsCustomer.loyaltyPoints,
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {request.acknowledgedBy && (
                      <div className="text-xs text-slate-500">
                        {t('billRequests.acknowledgedBy')} {request.acknowledgedBy.firstName} {request.acknowledgedBy.lastName}
                      </div>
                    )}
                  </div>

                  {/* Action Buttons */}
                  <div className="px-5 pb-5 flex gap-3">
                    {request.status === 'PENDING' ? (
                      <button
                        onClick={() => handleAcknowledge(request.id)}
                        disabled={acknowledgeRequest.isPending}
                        className="btn-main flex-1 gap-2 px-4 py-3 disabled:opacity-50 disabled:cursor-not-allowed min-h-11"
                      >
                        {acknowledgeRequest.isPending ? (
                          <Spinner size="sm" color="white" />
                        ) : (
                          <>
                            <Check className="h-4 w-4" />
                            {t('billRequests.acknowledge')}
                          </>
                        )}
                      </button>
                    ) : (
                      <button
                        onClick={() => handleComplete(request.id)}
                        disabled={completeRequest.isPending}
                        className="btn-main flex-1 gap-2 px-4 py-3 disabled:opacity-50 disabled:cursor-not-allowed min-h-11"
                      >
                        {completeRequest.isPending ? (
                          <Spinner size="sm" color="white" />
                        ) : (
                          <>
                            <Check className="h-4 w-4" />
                            {t('billRequests.complete')}
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
};

export default BillRequestsPanel;
