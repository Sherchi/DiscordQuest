export interface BotConfig {
  BotConfig: {
    token: string;
  };
  DatabaseConfig: {
    connectionString: string;
  };
  SaveConfig: {
    directory: string;
  };
  ScheduleConfig: {
    intervalMs: number;
  };
  WebConfig: {
    port: number;
  };
}