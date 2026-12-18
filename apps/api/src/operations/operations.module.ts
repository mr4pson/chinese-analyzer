import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../analytics/analytics.module';
import { OperationsController } from './operations.controller';
import { OperationsService } from './operations.service';

@Module({
  imports: [AnalyticsModule],
  controllers: [OperationsController],
  providers: [OperationsService],
})
export class OperationsModule {}
