import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AnalyticsModule } from './analytics/analytics.module';
import { AccessKeyGuard } from './common/access-key.guard';
import { OperationsModule } from './operations/operations.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [PrismaModule, AnalyticsModule, OperationsModule],
  providers: [
    {
      provide: APP_GUARD,
      useClass: AccessKeyGuard,
    },
  ],
})
export class AppModule {}
