import { Global, Module } from '@nestjs/common';
import { AppConfigService } from './config.service';
import { DatabaseService } from './database.service';
import { CryptoService } from './crypto.service';
import { OutboxService } from './outbox.service';
import { AuditService } from './audit.service';

@Global()
@Module({
  providers: [AppConfigService, DatabaseService, CryptoService, OutboxService, AuditService],
  exports: [AppConfigService, DatabaseService, CryptoService, OutboxService, AuditService],
})
export class CoreModule {}
