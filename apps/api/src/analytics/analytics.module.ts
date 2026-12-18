import { Module } from '@nestjs/common';
import { CollectorsModule } from '../collectors/collectors.module';
import { EconomicsService } from '../economics/economics.service';
import { PortfolioService } from '../portfolio/portfolio.service';
import { ScoringService } from '../scoring/scoring.service';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';

@Module({
  imports: [CollectorsModule],
  controllers: [AnalyticsController],
  providers: [
    EconomicsService,
    ScoringService,
    PortfolioService,
    AnalyticsService,
  ],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
