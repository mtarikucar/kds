import { Global, Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { PriceRulesController } from "./price-rules.controller";
import { PriceRulesService } from "./price-rules.service";

@Global()
@Module({
  imports: [PrismaModule],
  controllers: [PriceRulesController],
  providers: [PriceRulesService],
  exports: [PriceRulesService],
})
export class PriceRulesModule {}
