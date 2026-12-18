import { Module } from '@nestjs/common';
import { AnalyticsModule } from './analytics/analytics.module';
import { PrismaModule } from './prisma/prisma.module';

@Module({
  imports: [PrismaModule, AnalyticsModule],
})
export class AppModule {}
