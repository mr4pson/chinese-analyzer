import { Module } from '@nestjs/common';
import { OemTextParserService } from './oem-text-parser.service';

@Module({
  providers: [OemTextParserService],
  exports: [OemTextParserService],
})
export class CollectorsModule {}
