import { Module, forwardRef } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { SubscriptionsModule } from "../subscriptions/subscriptions.module";
import { KdsModule } from "../kds/kds.module";
import { AccountingModule } from "../accounting/accounting.module";

// Controllers
import { StockItemCategoriesController } from "./controllers/stock-item-categories.controller";
import { StockItemsController } from "./controllers/stock-items.controller";
import { StockImportController } from "./controllers/stock-import.controller";
import { RecipesController } from "./controllers/recipes.controller";
import { ModifierIngredientsController } from "./controllers/modifier-ingredients.controller";
import { SuppliersController } from "./controllers/suppliers.controller";
import { PurchaseOrdersController } from "./controllers/purchase-orders.controller";
import { IncomingInvoicesController } from "./controllers/incoming-invoices.controller";
import { PurchaseInvoicesController } from "./controllers/purchase-invoices.controller";
import { IngredientMovementsController } from "./controllers/ingredient-movements.controller";
import { WasteLogsController } from "./controllers/waste-logs.controller";
import { StockCountsController } from "./controllers/stock-counts.controller";
import { StockSettingsController } from "./controllers/stock-settings.controller";
import { StockDashboardController } from "./controllers/stock-dashboard.controller";
import { StockTransferController } from "./controllers/stock-transfer.controller";
import { GuidanceController } from "./controllers/guidance.controller";

// Services
import { StockItemCategoriesService } from "./services/stock-item-categories.service";
import { StockItemsService } from "./services/stock-items.service";
import { StockImportService } from "./services/stock-import.service";
import { RecipesService } from "./services/recipes.service";
import { ModifierIngredientsService } from "./services/modifier-ingredients.service";
import { RecipeCostingService } from "./services/recipe-costing.service";
import { SuppliersService } from "./services/suppliers.service";
import { PurchaseOrdersService } from "./services/purchase-orders.service";
import { IncomingInvoicesService } from "./services/incoming-invoices.service";
import { SupplierReturnsService } from "./services/supplier-returns.service";
import { DespatchNotesService } from "./services/despatch-notes.service";
import { PurchaseInvoicesService } from "./services/purchase-invoices.service";
import { IngredientMovementsService } from "./services/ingredient-movements.service";
import { WasteLogsService } from "./services/waste-logs.service";
import { StockCountsService } from "./services/stock-counts.service";
import { StockSettingsService } from "./services/stock-settings.service";
import { StockDeductionService } from "./services/stock-deduction.service";
import { StockAlertsService } from "./services/stock-alerts.service";
import { StockDashboardService } from "./services/stock-dashboard.service";
import { ReorderSuggestionService } from "./services/reorder-suggestion.service";
import { StockTransferService } from "./services/stock-transfer.service";
import { StockAlertsScheduler } from "./schedulers/stock-alerts.scheduler";
import { GuidanceService } from "./services/guidance.service";

@Module({
  imports: [
    PrismaModule,
    SubscriptionsModule,
    AccountingModule,
    forwardRef(() => KdsModule),
  ],
  controllers: [
    StockItemCategoriesController,
    // Before the items controller, whose ":id" would swallow "import".
    StockImportController,
    StockItemsController,
    RecipesController,
    ModifierIngredientsController,
    SuppliersController,
    PurchaseOrdersController,
    PurchaseInvoicesController,
    IncomingInvoicesController,
    IngredientMovementsController,
    WasteLogsController,
    StockCountsController,
    StockSettingsController,
    StockDashboardController,
    StockTransferController,
    GuidanceController,
  ],
  providers: [
    StockItemCategoriesService,
    StockItemsService,
    StockImportService,
    RecipesService,
    ModifierIngredientsService,
    RecipeCostingService,
    SuppliersService,
    PurchaseOrdersService,
    PurchaseInvoicesService,
    IncomingInvoicesService,
    SupplierReturnsService,
    DespatchNotesService,
    IngredientMovementsService,
    WasteLogsService,
    StockCountsService,
    StockSettingsService,
    StockDeductionService,
    StockAlertsService,
    StockDashboardService,
    ReorderSuggestionService,
    StockTransferService,
    StockAlertsScheduler,
    GuidanceService,
  ],
  exports: [StockDeductionService, StockAlertsService, StockItemsService],
})
export class StockManagementModule {}
