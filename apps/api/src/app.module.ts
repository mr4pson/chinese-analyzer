import { Module } from '@nestjs/common';
import { AnalyticsModule } from './analytics/analytics.module';
import { OperationsModule } from './operations/operations.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [PrismaModule, AnalyticsModule, OperationsModule],
})
export class AppModule {}
