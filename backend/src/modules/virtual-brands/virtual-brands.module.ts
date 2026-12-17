import { Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module";
import { VirtualBrandsController } from "./virtual-brands.controller";

@Module({
  imports: [PrismaModule],
  controllers: [VirtualBrandsController],
})
export class VirtualBrandsModule {}
