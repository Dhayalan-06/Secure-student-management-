import { Module } from '@nestjs/common';
import { HallticketController } from './hallticket.controller';
import { HallticketService } from './hallticket.service';

@Module({
  controllers: [HallticketController],
  providers: [HallticketService],
})
export class HallticketModule {}
