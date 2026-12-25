import { EmptyState } from '../../../components/ui/EmptyState';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Edit2, Trash2, Phone, Mail } from 'lucide-react';
import { useSuppliers, useCreateSupplier, useUpdateSupplier, useDeleteSupplier } from '../stockManagementApi';
import { type Supplier } from '../types';
import PhoneInput from '../../../components/ui/PhoneInput';
import Modal from '../../../components/ui/Modal';

interface SupplierFormProps {
  supplier: Supplier | null;
  onSave: (data: any) => void;
  onClose: () => void;
  isLoading: boolean;
}

const SupplierForm = ({ supplier, onSave, onClose, isLoading }: SupplierFormProps) => {
  const { t } = useTranslation('stock');
  const [form, setForm] = useState({
    name: supplier?.name || '',
    contactName: supplier?.contactName || '',
    email: supplier?.email || '',
    phone: supplier?.phone || '',
    address: supplier?.address || '',
    taxId: supplier?.taxId || '',
    taxOffice: supplier?.taxOffice || '',
    accountCode: supplier?.accountCode || '',
    paymentTerms: supplier?.paymentTerms || '',
    notes: supplier?.notes || '',
    isActive: supplier?.isActive ?? true,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(form);
  };

  return (
    <Modal isOpen onClose={onClose} title={supplier ? t('suppliers.edit') : t('suppliers.create')} size="md">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t('suppliers.name')} *</label>
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">{t('suppliers.contactName')}</label>
              <input value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm" />
            </div>
            <div>
              <PhoneInput
                label={t('suppliers.phone')}
                value={form.phone}
                onChange={(v) => setForm({ ...form, phone: v })}
              />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t('suppliers.email')}</label>
            <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t('suppliers.address')}</label>
            <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <label className="block text-sm font-medium text-gray-700">
              {t('suppliers.taxId')}
              <input inputMode="numeric" pattern="\d{10,11}" maxLength={11} value={form.taxId} onChange={(e) => setForm({ ...form, taxId: e.target.value.replace(/\D/g, '') })} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm font-normal" />
            </label>
            <label className="block text-sm font-medium text-gray-700">
              {t('suppliers.taxOffice')}
              <input maxLength={100} value={form.taxOffice} onChange={(e) => setForm({ ...form, taxOffice: e.target.value })} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm font-normal" />
            </label>
          </div>
          <label className="block text-sm font-medium text-gray-700">
            {t('suppliers.accountCode')}
            <input maxLength={30} value={form.accountCode} placeholder="320" onChange={(e) => setForm({ ...form, accountCode: e.target.value })} className="mt-1 w-full border rounded-lg px-3 py-2 text-sm font-normal" />
          </label>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t('suppliers.paymentTerms')}</label>
            <input value={form.paymentTerms} onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })} className="w-full border rounded-lg px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">{t('suppliers.notes')}</label>
            <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} className="w-full border rounded-lg px-3 py-2 text-sm" />
          </div>
          {supplier && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} className="rounded" />
              {t('common.active')}
            </label>
          )}
          <div className="flex justify-end gap-3 pt-4">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm border border-gray-300 rounded-lg hover:bg-gray-50">{t('common.cancel')}</button>
            <button type="submit" disabled={isLoading} className="btn-main px-4 py-2 text-sm disabled:opacity-50 min-h-11">{t('common.save')}</button>
          </div>
        </form>
    </Modal>
  );
};

const SuppliersTab = () => {
  const { t } = useTranslation('stock');
  const [showForm, setShowForm] = useState(false);
  const [editSupplier, setEditSupplier] = useState<Supplier | null>(null);

  const { data: suppliers = [], isLoading } = useSuppliers();
  const createMutation = useCreateSupplier();
  const updateMutation = useUpdateSupplier();
  const deleteMutation = useDeleteSupplier();

  const handleSave = async (data: any) => {
    if (editSupplier) {
      await updateMutation.mutateAsync({ id: editSupplier.id, data });
    } else {
      await createMutation.mutateAsync(data);
    }
    setShowForm(false);
    setEditSupplier(null);
  };

  const handleDelete = async (id: string) => {
    if (window.confirm(t('suppliers.confirmDelete'))) {
      await deleteMutation.mutateAsync(id);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold">{t('suppliers.title')}</h2>
        <button
          onClick={() => { setEditSupplier(null); setShowForm(true); }}
          className="btn-main gap-2 px-4 py-2 text-sm min-h-11"
        >
          <Plus className="h-4 w-4" />
          {t('suppliers.create')}
        </button>
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-gray-500">{t('common.loading')}</div>
      ) : suppliers.length === 0 ? (
        <EmptyState title={t('suppliers.noSuppliers')} />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {suppliers.map((supplier) => (
            <div key={supplier.id} className="bg-white shadow-card rounded-2xl p-4">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="font-semibold text-gray-900">{supplier.name}</h3>
                  {supplier.contactName && <p className="text-xs text-gray-500">{supplier.contactName}</p>}
                </div>
                <div className="flex items-center gap-1">
                  <button onClick={() => { setEditSupplier(supplier); setShowForm(true); }} className="p-1 text-gray-400 hover:text-blue-600">
                    <Edit2 className="h-4 w-4" />
                  </button>
                  <button onClick={() => handleDelete(supplier.id)} className="p-1 text-gray-400 hover:text-red-600">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="space-y-1 text-sm text-gray-600">
                {supplier.phone && (
                  <div className="flex items-center gap-2">
                    <Phone className="h-3 w-3" />
                    <span>{supplier.phone}</span>
                  </div>
                )}
                {supplier.email && (
                  <div className="flex items-center gap-2">
                    <Mail className="h-3 w-3" />
                    <span>{supplier.email}</span>
                  </div>
                )}
                {supplier.paymentTerms && (
                  <p className="text-xs text-gray-400 mt-2">{supplier.paymentTerms}</p>
                )}
              </div>
              {supplier._count && (
                <div className="mt-3 pt-3 border-t text-xs text-gray-500">
                  {supplier._count.supplierStockItems} {t('suppliers.items')} · {supplier._count.purchaseOrders} {t('purchaseOrders.title')}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {showForm && (
        <SupplierForm
          supplier={editSupplier}
          onSave={handleSave}
          onClose={() => { setShowForm(false); setEditSupplier(null); }}
          isLoading={createMutation.isPending || updateMutation.isPending}
        />
      )}
    </div>
  );
};

export default SuppliersTab;
