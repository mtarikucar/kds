import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Clock,
  Link2,
  ListPlus,
  MoreHorizontal,
  Plus,
  Sparkles,
  Store,
  Languages,
  Trash2,
} from "lucide-react";
import {
  useCategories,
  useProducts,
  useCreateCategory,
  useUpdateCategory,
  useDeleteCategory,
  useDeleteProduct,
  useAutoTranslateMenu,
} from "../../features/menu/menuApi";
import MenuTranslationsEditor from "../../components/menu/MenuTranslationsEditor";
import {
  Category,
  MenuTextTranslations,
  Product,
  ModifierGroup,
  Modifier,
  CreateModifierGroupDto,
  CreateModifierDto,
} from "../../types";
import {
  useModifierGroups,
  useCreateModifierGroup,
  useUpdateModifierGroup,
  useDeleteModifierGroup,
  useCreateModifier,
  useUpdateModifier,
  useDeleteModifier,
} from "../../features/modifiers/modifiersApi";
import {
  ModifierGroupModal,
  ModifierItemModal,
} from "../../components/modifiers";
import Button from "../../components/ui/Button";
import Modal from "../../components/ui/Modal";
import Input from "../../components/ui/Input";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "../../components/ui/dropdown-menu";
import { BulkAddModalBody } from "../../components/product/BulkAddModal";
import { useSubscription } from "../../contexts/SubscriptionContext";
import {
  createCategorySchema,
  type CategoryFormData,
} from "./menuManagement/menuSchemas";
import MenuShelves from "./menuManagement/MenuShelves";
import MenuTree from "./menuManagement/MenuTree";
import HappyHoursModal from "../../components/priceRules/HappyHoursModal";
import VirtualBrandsModal from "../../components/virtualBrands/VirtualBrandsModal";
import { useVirtualBrands } from "../../features/virtualBrands/virtualBrandsApi";
import ProductEditorPage from "./ProductEditorPage";
import MenuImportTab from "./menuManagement/MenuImportTab";
import MenuSourceTab from "./menuManagement/MenuSourceTab";
import BulkAiPhotosButton from "../../components/product/BulkAiPhotosButton";
import Spinner from "../../components/ui/Spinner";
import { ErrorState } from "../../components/ui/ErrorState";
import UpgradePrompt from "../../components/subscriptions/UpgradePrompt";
import { cn } from "../../lib/utils";
import { useMenuImportStatus } from "../../features/menu/menuApi";
import PageBand from "../../components/layout/PageBand";

const MenuManagementPage = () => {
  const { t } = useTranslation(["menu", "common", "subscriptions"]);
  const navigate = useNavigate();
  const { checkLimit } = useSubscription();

  // Create translated schema
  const categorySchema = createCategorySchema(t);

  /** What the right-hand panel is showing. */
  type Selection =
    | { type: "product"; id: string }
    | { type: "new"; categoryId?: string };
  const [selection, setSelection] = useState<Selection | null>(null);
  // One "Toplu ekle" entry point, three ways in: give a source (link/PDF/
  // Excel), take it from a photo, or type products by hand. All three mount
  // into the SAME page-owned modal below so all three share one importDirty
  // guard instead of each tab needing its own Modal + close-confirmation.
  type ImportMode = "source" | "photo" | "manual" | null;
  const [importMode, setImportMode] = useState<ImportMode>(null);
  // True while the open tab holds unsaved input (a draft, a pending parse,
  // or typed-but-uncommitted bulk rows) — the Modal closes on Escape/backdrop
  // unconditionally, which would unmount the tab and destroy a
  // quota-consuming parse + manual edits.
  const [importDirty, setImportDirty] = useState(false);
  const { data: menuImportStatus } = useMenuImportStatus();
  const autoTranslate = useAutoTranslateMenu();
  // Deep link from quick setup / e-mails: /admin/menu?import=photo|source|manual
  // opens that way in straight away (then drops the param so a reload or
  // back-navigation doesn't reopen it).
  const [searchParams, setSearchParams] = useSearchParams();
  const importParam = searchParams.get("import");
  useEffect(() => {
    if (importParam === "photo" || importParam === "source" || importParam === "manual") {
      setImportMode(importParam);
      const next = new URLSearchParams(searchParams);
      next.delete("import");
      setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importParam]);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [happyOpen, setHappyOpen] = useState(false);
  const [brandsOpen, setBrandsOpen] = useState(false);
  // ?open=happy-hours comes from the growth page.
  useEffect(() => {
    if (searchParams.get("open") !== "happy-hours") return;
    setHappyOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete("open");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);
  const { data: brands = [] } = useVirtualBrands();
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [allCategoriesExpanded, setAllCategoriesExpanded] = useState(true);

  // Modifier states
  const [modifierGroupModalOpen, setModifierGroupModalOpen] = useState(false);
  const [modifierItemModalOpen, setModifierItemModalOpen] = useState(false);
  const [editingModifierGroup, setEditingModifierGroup] =
    useState<ModifierGroup | null>(null);
  const [editingModifier, setEditingModifier] = useState<Modifier | null>(null);
  const [selectedGroupIdForModifier, setSelectedGroupIdForModifier] =
    useState<string>("");

  const {
    data: categories,
    isLoading: categoriesLoading,
    isError: categoriesError,
    error: categoriesErrorObj,
    refetch: refetchCategories,
  } = useCategories();
  const {
    data: products,
    isLoading: productsLoading,
    isError: productsError,
    error: productsErrorObj,
    refetch: refetchProducts,
  } = useProducts();

  // Check limits for categories and products
  const categoryLimit = checkLimit("maxCategories", categories?.length ?? 0);
  const productLimit = checkLimit("maxProducts", products?.length ?? 0);
  const canAddCategory = categoryLimit.allowed;
  const canAddProduct = productLimit.allowed;
  const { mutate: createCategory, isPending: isCreatingCategory } =
    useCreateCategory();
  const { mutate: updateCategory, isPending: isUpdatingCategory } =
    useUpdateCategory();
  const isSavingCategory = isCreatingCategory || isUpdatingCategory;
  const { mutate: deleteCategory } = useDeleteCategory();
  const { mutate: deleteProduct } = useDeleteProduct();

  // Modifier hooks
  const { data: modifierGroups, isLoading: modifierGroupsLoading } =
    useModifierGroups(true);
  const { mutate: createModifierGroup, isPending: isCreatingModifierGroup } =
    useCreateModifierGroup();
  const { mutate: updateModifierGroup, isPending: isUpdatingModifierGroup } =
    useUpdateModifierGroup();
  const { mutate: deleteModifierGroup } = useDeleteModifierGroup();
  const { mutate: createModifier, isPending: isCreatingModifier } =
    useCreateModifier();
  const { mutate: updateModifier, isPending: isUpdatingModifier } =
    useUpdateModifier();
  const { mutate: deleteModifier } = useDeleteModifier();

  const [categoryTranslations, setCategoryTranslations] =
    useState<MenuTextTranslations>(null);
  const categoryForm = useForm<CategoryFormData>({
    resolver: zodResolver(categorySchema),
  });

  const handleOpenCategoryModal = (category?: Category) => {
    if (category) {
      setEditingCategory(category);
      categoryForm.reset({
        name: category.name,
        description: category.description || "",
        displayOrder: category.displayOrder,
        virtualBrandId: category.virtualBrandId ?? "",
      });
      setCategoryTranslations(category.translations ?? null);
    } else {
      setEditingCategory(null);
      categoryForm.reset({});
      setCategoryTranslations(null);
    }
    setCategoryModalOpen(true);
  };

  // The product add/edit experience is now a dedicated page, not a modal.
  const handleOpenProductModal = (product?: Product, categoryId?: string) => {
    if (product) {
      navigate(`/admin/menu/products/${product.id}/edit`);
    } else {
      navigate(
        `/admin/menu/products/new${categoryId ? `?categoryId=${categoryId}` : ""}`,
      );
    }
  };

  const handleCloseImportModal = () => {
    if (
      importDirty &&
      !window.confirm(
        t(
          "menu.importCloseConfirm",
          "İçe aktarma taslağı kaydedilmedi — kapatırsanız taslak ve düzenlemeleriniz silinecek. Yine de kapatılsın mı?",
        ),
      )
    ) {
      return;
    }
    setImportMode(null);
    setImportDirty(false);
  };

  // What a deliberate, completed dismissal of the import modal means —
  // shared by manual mode's Cancel/finished-commit (BulkAddModalBody's
  // onDone) so it resets importDirty exactly like the confirmed-close path
  // does. Calling setImportMode(null) alone left importDirty stuck at
  // whatever the tab last reported: harmless today (the next tab's mount
  // effect self-corrects it before any user input reaches it) but one
  // refactor away from a stale-true flag surviving to matter.
  const closeImportModal = () => {
    setImportMode(null);
    setImportDirty(false);
  };

  const handleCategorySubmit = (form: CategoryFormData) => {
    // An empty brand pick means "main brand" (null), not an invalid id.
    const data = {
      ...form,
      virtualBrandId: form.virtualBrandId || null,
      translations: categoryTranslations ?? null,
    };
    // Double-submit guard: Enter + click (or two quick clicks) while the
    // first mutation is in flight would create the category twice.
    if (isSavingCategory) return;
    if (editingCategory) {
      updateCategory(
        { id: editingCategory.id, data },
        {
          onSuccess: () => {
            setCategoryModalOpen(false);
            categoryForm.reset();
          },
        },
      );
    } else {
      createCategory(data, {
        onSuccess: () => {
          setCategoryModalOpen(false);
          categoryForm.reset();
        },
      });
    }
  };

  const handleDeleteCategoryConfirm = (category: Category) => {
    if (confirm(t("menu.confirmDeleteCategory"))) {
      deleteCategory(category.id);
    }
  };

  const handleDeleteProductConfirm = (product: Product) => {
    if (confirm(t("menu.confirmDeleteItem"))) {
      deleteProduct(product.id);
    }
  };

  // Modifier Handlers
  const handleOpenModifierGroupModal = (group?: ModifierGroup) => {
    if (group) {
      setEditingModifierGroup(group);
    } else {
      setEditingModifierGroup(null);
    }
    setModifierGroupModalOpen(true);
  };

  const handleModifierGroupSubmit = (data: CreateModifierGroupDto) => {
    if (editingModifierGroup) {
      updateModifierGroup(
        { id: editingModifierGroup.id, data },
        {
          onSuccess: () => {
            setModifierGroupModalOpen(false);
            setEditingModifierGroup(null);
          },
        },
      );
    } else {
      createModifierGroup(data, {
        onSuccess: () => {
          setModifierGroupModalOpen(false);
        },
      });
    }
  };

  const handleDeleteModifierGroup = (group: ModifierGroup) => {
    if (confirm(t("menu.confirmDeleteModifierGroup"))) {
      deleteModifierGroup(group.id);
    }
  };

  const handleOpenModifierItemModal = (
    groupId: string,
    modifier?: Modifier,
  ) => {
    setSelectedGroupIdForModifier(groupId);
    if (modifier) {
      setEditingModifier(modifier);
    } else {
      setEditingModifier(null);
    }
    setModifierItemModalOpen(true);
  };

  const handleModifierItemSubmit = (data: CreateModifierDto) => {
    if (editingModifier) {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { groupId, ...updateData } = data;
      updateModifier(
        { id: editingModifier.id, data: updateData },
        {
          onSuccess: () => {
            setModifierItemModalOpen(false);
            setEditingModifier(null);
          },
        },
      );
    } else {
      createModifier(data, {
        onSuccess: () => {
          setModifierItemModalOpen(false);
        },
      });
    }
  };

  const handleDeleteModifier = (modifier: Modifier) => {
    if (confirm(t("menu.confirmDeleteModifier"))) {
      deleteModifier(modifier.id);
    }
  };

  const isLoading = categoriesLoading || productsLoading;

  // Selection drives the right-hand panel. `new` carries the category the
  // operator was standing in, so "+" inside a category lands pre-filled.
  const selectedProduct = useMemo(
    () =>
      selection?.type === "product"
        ? (products ?? []).find((p) => p.id === selection.id) ?? null
        : null,
    [selection, products],
  );

  const closePanel = () => setSelection(null);

  return (
    // From lg up this page is a two-pane workspace that fills the shell's
    // content area exactly and lets each pane scroll on its own — h-full
    // resolves against <main>, so it stays right whatever the header and
    // banners are doing (see the page-height contract in Layout.tsx).
    // Below lg it is a plain stacked page that scrolls in <main>.
    <div className="flex flex-col gap-4 lg:h-full lg:min-h-0">
      <PageBand
        at="bar"
        title={t("menu.title")}
        actions={
          <>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              {/* Not gated by canAddProduct: the two AI-backed options below
                  cost a credit on a draft that can include price-UPDATE
                  rows via "Fiyatı güncelle" — commitDraft's plan-limit
                  pre-check only counts rows that will actually be CREATEd
                  (see T7), so a tenant sitting at their product limit can
                  still legitimately run an update-only price import. Only
                  the manual/create-only path below is gated. */}
              <Button variant="outline">
                <ListPlus className="mr-1.5 h-4 w-4" />
                {t("menu.bulkAdd", "Toplu ekle")}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {/* NOT gated on menuImportStatus.configured: a CSV/XLSX whose
                  headers we recognise never calls the model, so this option
                  works with no AI key/entitlement at all — same free
                  bulk-entry capability "Manuel toplu ekle" already gets
                  ungated below. If the operator's source DOES need the
                  model (PDF/HTML/unrecognised headers), the server's 403/503
                  surfaces through the normal error toast inside that flow. */}
              <DropdownMenuItem onClick={() => setImportMode("source")}>
                <Link2 className="mr-2 h-4 w-4" />
                {t("menu.importFromSource", "Kaynak ver (link / PDF / Excel)")}
              </DropdownMenuItem>
              {/* Photo digitisation is ALWAYS a model call — stays gated on
                  whether AI import is configured at all. */}
              {menuImportStatus?.configured !== false && (
                <DropdownMenuItem onClick={() => setImportMode("photo")}>
                  <Sparkles className="mr-2 h-4 w-4" />
                  {t("menu.importAction", "Fotoğraftan menü")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onClick={() => setImportMode("manual")}
                disabled={!canAddProduct}
              >
                <ListPlus className="mr-2 h-4 w-4" />
                {t("menu.bulkAddManual", "Manuel toplu ekle")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <BulkAiPhotosButton />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" aria-label={t("menu.moreTools")} title={t("menu.moreTools")} className="px-3.5 max-sm:!flex-none">
                <MoreHorizontal className="h-5 w-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {menuImportStatus?.configured !== false && (
                <DropdownMenuItem
                  onClick={() => autoTranslate.mutate({})}
                  disabled={autoTranslate.isPending || !(products ?? []).length}
                  title={t("translations.autoHint")}
                >
                  <Languages className="me-2 h-4 w-4" />
                  {autoTranslate.isPending
                    ? t("translations.autoRunning")
                    : t("translations.autoButton")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => setHappyOpen(true)}>
                <Clock className="me-2 h-4 w-4" />
                {t("priceRules.happyOpen")}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setBrandsOpen(true)}>
                <Store className="me-2 h-4 w-4" />
                {t("brands.open")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            onClick={() => setSelection({ type: "new" })}
            disabled={!canAddProduct}
          >
            <Plus className="mr-1.5 h-4 w-4" />
            {t("menu.addItem", "Yeni ürün")}
          </Button>
          </>
        }
      />

      {!canAddProduct && (
        <div className="lg:shrink-0">
          <UpgradePrompt
            limitKey="maxProducts"
            currentCount={products?.length ?? 0}
            limit={productLimit.limit}
            compact
          />
        </div>
      )}

      {isLoading ? (
        <div className="flex justify-center py-16 lg:shrink-0">
          <Spinner />
        </div>
      ) : categoriesError || productsError ? (
        <ErrorState
          error={categoriesError ? categoriesErrorObj : productsErrorObj}
          onRetry={() => {
            refetchCategories();
            refetchProducts();
          }}
        />
      ) : (
        <div className="grid gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-[19rem_minmax(0,1fr)]">
          {/* The spine. Hidden on a phone once something is open: two panes
              side by side at 390px is neither.
              lg:h-full — not max-h plus a 100vh guess — is what makes
              MenuTree's own `flex-1 overflow-y-auto` bound and scroll. A
              max-height alone leaves this box's height indefinite, so the
              tree's h-full collapsed to auto and overflow-hidden ate the
              bottom of the list: 263px of categories unreachable at
              1280x720, with no scrollbar anywhere to reveal them. */}
          <aside
            className={cn(
              "overflow-hidden rounded-2xl bg-white shadow-card lg:h-full lg:min-h-0",
              selection ? "hidden lg:block" : "block",
            )}
          >
            <MenuTree
              categories={categories ?? []}
              products={products ?? []}
              selectedProductId={
                selection?.type === "product" ? selection.id : null
              }
              onSelectProduct={(product) =>
                setSelection({ type: "product", id: product.id })
              }
              onAddProduct={(categoryId) =>
                setSelection({ type: "new", categoryId })
              }
              onAddCategory={() => handleOpenCategoryModal()}
              onEditCategory={handleOpenCategoryModal}
              canAddProduct={canAddProduct}
              canAddCategory={canAddCategory}
            />
          </aside>

          <section
            className={cn(
              "lg:flex lg:h-full lg:min-h-0 lg:flex-col",
              selection
                ? "block rounded-2xl bg-white shadow-card lg:overflow-hidden"
                : "hidden lg:-m-2 lg:block lg:h-[calc(100%+1rem)] lg:overflow-y-auto lg:p-2",
            )}
          >
            {selection ? (
              <>
                <div className="flex items-center justify-between gap-2 px-4 pt-3 lg:shrink-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={closePanel}
                      className="grid h-10 w-10 place-items-center rounded-btn text-slate-700 hover:bg-slate-100"
                      aria-label={t("common:app.back", "Geri")}
                    >
                      <ArrowLeft className="h-5 w-5" />
                    </button>
                    <h2 className="truncate text-xl font-extrabold text-slate-900">
                      {selection.type === "new"
                        ? t("menu.addItem", "Yeni ürün")
                        : selectedProduct?.name ?? ""}
                    </h2>
                  </div>
                  {selection.type === "product" && selectedProduct && (
                    <button
                      type="button"
                      onClick={() => {
                        handleDeleteProductConfirm(selectedProduct);
                        closePanel();
                      }}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {t("common:app.delete", "Sil")}
                    </button>
                  )}
                </div>

                <div className="p-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
                  {/* key: remount on selection change so the editor's form
                      state and draft ref never leak between products. */}
                  <ProductEditorPage
                    key={
                      selection.type === "product"
                        ? selection.id
                        : `new-${selection.categoryId ?? "none"}`
                    }
                    embedded
                    productId={
                      selection.type === "product" ? selection.id : undefined
                    }
                    defaultCategoryId={
                      selection.type === "new" ? selection.categoryId : undefined
                    }
                    onSaved={closePanel}
                    onCancel={closePanel}
                  />
                </div>
              </>
            ) : (
              <MenuShelves
                categories={categories ?? []}
                products={products ?? []}
                onSelectProduct={(product) =>
                  setSelection({ type: "product", id: product.id })
                }
                onAddProduct={(categoryId) =>
                  setSelection({ type: "new", categoryId })
                }
                canAddProduct={canAddProduct}
              />
            )}
          </section>
        </div>
      )}

      {/* One "Toplu ekle" entry point, three ways in — all three mount here
          so all three share this ONE page-owned modal's importDirty guard
          (only a page-owned modal can carry it: an Escape or backdrop click
          must not silently destroy a parse the tenant was charged for). */}
      <Modal
        isOpen={importMode !== null}
        onClose={handleCloseImportModal}
        title={
          importMode === "source"
            ? t("menu.importFromSource", "Kaynak ver (link / PDF / Excel)")
            : importMode === "photo"
              ? t("menu.importAction", "Fotoğraftan menü")
              : t("menu.bulkAddManual", "Manuel toplu ekle")
        }
        size="full"
      >
        {(importMode === "photo" || importMode === "source") &&
          menuImportStatus?.welcomeAvailable && (
            <p className="mb-4 rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800">
              {t(
                "menu.welcomeImportFree",
                "Your first menu import is free: upload your menu and check the list before saving.",
              )}
            </p>
          )}
        {importMode === "source" && <MenuSourceTab onDirtyChange={setImportDirty} />}
        {importMode === "photo" && <MenuImportTab onDirtyChange={setImportDirty} />}
        {importMode === "manual" && (
          <BulkAddModalBody
            onDone={closeImportModal}
            onDirtyChange={setImportDirty}
          />
        )}
      </Modal>


      <HappyHoursModal isOpen={happyOpen} onClose={() => setHappyOpen(false)} />
      <VirtualBrandsModal
        isOpen={brandsOpen}
        onClose={() => setBrandsOpen(false)}
      />

      {/* Category Modal */}
      <Modal
        isOpen={categoryModalOpen}
        onClose={() => setCategoryModalOpen(false)}
        title={editingCategory ? t("menu.editCategory") : t("menu.addCategory")}
        size="sm"
      >
        <form
          onSubmit={categoryForm.handleSubmit(handleCategorySubmit)}
          className="space-y-3"
        >
          <Input
            label={t("menu.categoryName")}
            error={categoryForm.formState.errors.name?.message}
            {...categoryForm.register("name")}
          />
          <Input
            label={t("menu.description")}
            error={categoryForm.formState.errors.description?.message}
            {...categoryForm.register("description")}
          />
          {brands.length > 0 && (
            <label className="block text-sm font-medium text-slate-700">
              {t("brands.categoryBrand")}
              <select
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                {...categoryForm.register("virtualBrandId")}
              >
                <option value="">{t("brands.mainBrand")}</option>
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <MenuTranslationsEditor
            value={categoryTranslations}
            onChange={setCategoryTranslations}
            withDescription={false}
          />
          <div className="flex gap-3">
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              onClick={() => setCategoryModalOpen(false)}
            >
              {t("common:app.cancel")}
            </Button>
            <Button
              type="submit"
              className="flex-1"
              isLoading={isSavingCategory}
              disabled={isSavingCategory}
            >
              {editingCategory
                ? t("common:app.update")
                : t("common:app.create")}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modifier Group Modal */}
      <ModifierGroupModal
        isOpen={modifierGroupModalOpen}
        onClose={() => {
          setModifierGroupModalOpen(false);
          setEditingModifierGroup(null);
        }}
        onSubmit={handleModifierGroupSubmit}
        editingGroup={editingModifierGroup}
        isLoading={isCreatingModifierGroup || isUpdatingModifierGroup}
      />

      {/* Modifier Item Modal */}
      <ModifierItemModal
        isOpen={modifierItemModalOpen}
        onClose={() => {
          setModifierItemModalOpen(false);
          setEditingModifier(null);
        }}
        onSubmit={handleModifierItemSubmit}
        editingModifier={editingModifier}
        groupId={selectedGroupIdForModifier}
        isLoading={isCreatingModifier || isUpdatingModifier}
      />
    </div>
  );
};

export default MenuManagementPage;
