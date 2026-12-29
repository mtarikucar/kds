import { useEffect, useState, useMemo, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useCustomers, useDeleteCustomer } from '../../features/customers/customersApi';
import Button from '../../components/ui/Button';
import { Card, CardContent } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import Modal from '../../components/ui/Modal';
import CustomerFormModal from '../../components/customers/CustomerFormModal';
import { Customer } from '../../types';
import { Wallet, ShoppingBag, Star, AlertTriangle, Plus, Gift, Stamp, Disc3, BellRing, MoreHorizontal } from 'lucide-react';
import LoyaltySettingsModal from '../../components/customers/LoyaltySettingsModal';
import StampCardSettingsModal from '../../components/stampCard/StampCardSettingsModal';
import WheelSettingsModal from '../../components/stampCard/WheelSettingsModal';
import PushCampaignsModal from '../../components/push/PushCampaignsModal';
import { useAuthStore } from '../../store/authStore';
import { useCurrency, SUPPORTED_CURRENCIES } from '../../hooks/useCurrency';
import { Tally } from '../../components/ui/Tally';
import { EmptyState } from '../../components/ui/EmptyState';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import { PageTitle, PageActions } from '../../components/layout/PageTitle';
import { rewardsHere } from '../../features/nativeApp/appPages';

const CustomersPage = () => {
  const { t } = useTranslation('customers');
  const navigate = useNavigate();
  const { data: customersPage, isLoading, isError, error, refetch } = useCustomers();
  const customers: Customer[] = customersPage?.data ?? [];
  const { mutate: deleteCustomer } = useDeleteCustomer();
  const currencyCode = useCurrency();
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [customerToDelete, setCustomerToDelete] = useState<Customer | null>(null);
  const [loyaltyOpen, setLoyaltyOpen] = useState(false);
  const [stampOpen, setStampOpen] = useState(false);
  const [wheelOpen, setWheelOpen] = useState(false);
  const [pushOpen, setPushOpen] = useState(false);
  const isAdmin = useAuthStore((state) => state.user?.role === 'ADMIN');
  // ?open=stamp etc. comes from the growth page.
  const [searchParams, setSearchParams] = useSearchParams();
  const wanted = searchParams.get('open');
  useEffect(() => {
    if (!wanted) return;
    if (isAdmin) {
      if (wanted === 'loyalty' && rewardsHere()) setLoyaltyOpen(true);
      if (wanted === 'stamp' && rewardsHere()) setStampOpen(true);
      if (wanted === 'wheel' && rewardsHere()) setWheelOpen(true);
      if (wanted === 'push') setPushOpen(true);
    }
    setSearchParams({}, { replace: true });
  }, [wanted, isAdmin, setSearchParams]);

  // Format currency based on tenant settings
  const formatCurrency = useCallback((amount: number) => {
    const currency = SUPPORTED_CURRENCIES.find(c => c.code === currencyCode);
    const symbol = currency?.symbol || '₺';
    return `${symbol}${amount.toFixed(2)}`;
  }, [currencyCode]);

  const filteredCustomers = customers.filter((customer: Customer) =>
    customer.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    customer.email?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    customer.phone?.includes(searchTerm)
  );

  // Calculate statistics
  const stats = useMemo(() => {
    return {
      totalCustomers: customers.length,
      totalSpent: customers.reduce((sum: number, c: Customer) => sum + (parseFloat(String(c.totalSpent)) || 0), 0),
      totalOrders: customers.reduce((sum: number, c: Customer) => sum + (c.totalOrders || 0), 0),
      totalPoints: customers.reduce((sum: number, c: Customer) => sum + (c.loyaltyPoints || 0), 0),
    };
  }, [customers]);

  const handleDeleteClick = (customer: Customer) => {
    setCustomerToDelete(customer);
    setShowDeleteModal(true);
  };

  const handleDeleteConfirm = () => {
    if (customerToDelete) {
      deleteCustomer(customerToDelete.id);
      setShowDeleteModal(false);
      setCustomerToDelete(null);
    }
  };

  const handleAddCustomer = () => {
    setSelectedCustomer(null);
    setIsModalOpen(true);
  };

  const handleEditCustomer = (customer: Customer) => {
    setSelectedCustomer(customer);
    setIsModalOpen(true);
  };

  const handleViewCustomer = (id: string) => {
    navigate(`/customers/${id}`);
  };

  if (isLoading) {
    return (
      <div className="flex h-full min-h-[24rem] items-center justify-center">
        <div className="text-slate-600">{t('common:app.loading')}</div>
      </div>
    );
  }

  // Without this branch a failed fetch fell through to the "no customers"
  // empty state — misleading the operator into thinking the list is empty.
  if (isError) {
    return <ErrorState error={error} onRetry={() => refetch()} className="h-full min-h-[24rem]" />;
  }

  return (
    <div className="space-y-6">
      <PageTitle>{t('customers.title')}</PageTitle>
      <PageActions>
        <Button onClick={handleAddCustomer}>
          <Plus className="h-4 w-4 mr-2" />
          {t('customers.addCustomer')}
        </Button>
        {isAdmin && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" aria-label={t('customers.rewards')} title={t('customers.rewards')}>
                <MoreHorizontal className="h-5 w-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {rewardsHere() && (
                <>
                  <DropdownMenuItem onClick={() => setLoyaltyOpen(true)}>
                    <Gift className="h-4 w-4 mr-2" />
                    {t('loyaltySettings.open')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setStampOpen(true)}>
                    <Stamp className="h-4 w-4 mr-2" />
                    {t('stampCard.open')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setWheelOpen(true)}>
                    <Disc3 className="h-4 w-4 mr-2" />
                    {t('wheel.open')}
                  </DropdownMenuItem>
                </>
              )}
              <DropdownMenuItem onClick={() => setPushOpen(true)}>
                <BellRing className="h-4 w-4 mr-2" />
                {t('push.open')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </PageActions>

      {customers.length > 0 && (
        <>
          <Tally
            items={[
              { label: t('customers.title'), value: stats.totalCustomers },
              { label: t('customers.totalSpent'), value: formatCurrency(stats.totalSpent) },
              { label: t('customers.totalOrders'), value: stats.totalOrders },
              ...(rewardsHere() ? [{ label: t('customers.loyaltyPoints'), value: stats.totalPoints }] : []),
            ]}
          />
          <input
            type="search"
            placeholder={t('customers.search')}
            aria-label={t('customers.search')}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="search-pill"
          />
        </>
      )}

      {/* Customer List */}
      <div className="grid gap-4">
        {filteredCustomers.length === 0 ? (
          <EmptyState
            title={searchTerm ? t('customers.noSearchResults') : t('customers.noCustomers')}
            description={searchTerm ? t('customers.noSearchResultsDescription') : t('customers.noCustomersDescription')}
            actionLabel={searchTerm ? undefined : t('customers.addFirstCustomer')}
            onAction={handleAddCustomer}
          />
        ) : (
          filteredCustomers.map((customer: Customer) => (
            <div
              key={customer.id}
              className="group sheet p-4 sm:px-5"
            >
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex-1 min-w-0 w-full sm:w-auto">
                  <div className="flex items-center gap-3">
                    <div className="avatar h-12 w-12 text-lg">
                      {customer.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="font-heading text-lg font-bold text-slate-900 truncate">{customer.name}</h3>
                      <div className="flex flex-col sm:flex-row sm:gap-4 text-sm text-slate-500">
                        {customer.email && <span className="truncate">{customer.email}</span>}
                        {customer.phone && <span>{customer.phone}</span>}
                      </div>
                    </div>
                  </div>

                  {/* Stats */}
                  <div className="flex flex-wrap gap-4 mt-3 text-sm">
                    <div className="flex items-center gap-1.5">
                      <ShoppingBag className="w-4 h-4 text-slate-400" />
                      <span className="text-slate-600">{customer.totalOrders || 0}</span>
                      <span className="text-slate-400">{t('customers.orders')}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Wallet className="w-4 h-4 text-slate-400" />
                      <span className="text-slate-600 font-medium">{formatCurrency(Number(customer.totalSpent) || 0)}</span>
                    </div>
                    {rewardsHere() && (
                      <div className="flex items-center gap-1.5">
                        <Star className="w-4 h-4 text-slate-400" />
                        <span className="text-slate-600">{customer.loyaltyPoints || 0}</span>
                        <span className="text-slate-400">{t('customers.points')}</span>
                      </div>
                    )}
                    {Number(customer.accountBalance ?? 0) > 0 && (
                      <span className="rounded-chip bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
                        {t('customers.account.owes', { amount: formatCurrency(Number(customer.accountBalance)) })}
                      </span>
                    )}
                  </div>

                  {/* Tags */}
                  {customer.tags && customer.tags.length > 0 && (
                    <div className="flex gap-2 mt-3 flex-wrap">
                      {customer.tags.map((tag: string) => (
                        <span
                          key={tag}
                          className="px-2 py-1 text-xs font-medium bg-slate-100 text-slate-700 rounded-chip"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div className="flex gap-2 w-full sm:w-auto">
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1 sm:flex-none"
                    onClick={() => handleViewCustomer(customer.id)}
                  >
                    {t('common:app.view')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="flex-1 sm:flex-none"
                    onClick={() => handleEditCustomer(customer)}
                  >
                    {t('common:app.edit')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="flex-1 sm:flex-none text-red-500 hover:bg-red-50 hover:text-red-600"
                    onClick={() => handleDeleteClick(customer)}
                  >
                    {t('common:app.delete')}
                  </Button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Customer Form Modal */}
      <CustomerFormModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        customer={selectedCustomer}
      />

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={showDeleteModal}
        onClose={() => {
          setShowDeleteModal(false);
          setCustomerToDelete(null);
        }}
        title={t('customers.deleteCustomer')}
      >
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <div className="h-12 w-12 rounded-full bg-red-100 flex items-center justify-center">
              <AlertTriangle className="h-6 w-6 text-red-600" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-slate-900">{t('customers.deleteCustomer')}</h3>
              <p className="text-sm text-slate-500">{t('common:messages.actionCannotBeUndone')}</p>
            </div>
          </div>

          <p className="text-slate-700">
            {t('common:messages.confirmDeleteCustomer')} <strong>{customerToDelete?.name}</strong>?
          </p>

          <div className="flex gap-3 pt-2">
            <Button
              variant="outline"
              className="flex-1"
              onClick={() => {
                setShowDeleteModal(false);
                setCustomerToDelete(null);
              }}
            >
              {t('common:app.cancel')}
            </Button>
            <Button
              variant="danger"
              className="flex-1"
              onClick={handleDeleteConfirm}
            >
              {t('common:app.delete')}
            </Button>
          </div>
        </div>
      </Modal>
      <LoyaltySettingsModal isOpen={loyaltyOpen} onClose={() => setLoyaltyOpen(false)} />
      <StampCardSettingsModal isOpen={stampOpen} onClose={() => setStampOpen(false)} />
      <WheelSettingsModal isOpen={wheelOpen} onClose={() => setWheelOpen(false)} />
      <PushCampaignsModal isOpen={pushOpen} onClose={() => setPushOpen(false)} />
    </div>
  );
};

export default CustomersPage;
