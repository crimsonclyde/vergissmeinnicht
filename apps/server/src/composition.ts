import {createAskOpenAI} from './integrations/ask-openai.ts';
import { createAskRepository, createSessionAccess } from '@vergissmeinnicht/database';
import type {AskProvider,AskDeps} from '@vergissmeinnicht/application';
import { createAddressSearch } from './map-data/address-search.ts';
import { createMapRepository, createMapMediaRepository, mapAttachmentPolicy } from '@vergissmeinnicht/database';
import type { MapDeps } from '@vergissmeinnicht/application';
import { createChatGptFileSource, type ChatGptFileSource } from './integrations/chatgpt-files.ts';
import {backupDatabase,createMcpFileHostRepository,createMcpRepository} from '@vergissmeinnicht/database';
import {createRecipeRepository,recipeAttachmentPolicy,listAttachmentPolicy,createGazetteRepository,createGazetteWeatherLogRepository} from '@vergissmeinnicht/database';
import type {RecipeDeps,GazetteDeps} from '@vergissmeinnicht/application';
import {createAttachmentStore} from '@vergissmeinnicht/media';
import {createAttachmentRepository,journalAttachmentPolicy,createAttachmentAdmin} from '@vergissmeinnicht/database';
import type {AttachmentDeps} from '@vergissmeinnicht/application';
import type { BringDeps } from '@vergissmeinnicht/application';
import { createBringRepository } from '@vergissmeinnicht/database';
import type { ProgressRepository } from '@vergissmeinnicht/application';
import { createProgressRepository } from '@vergissmeinnicht/database';
import type { JournalDeps } from '@vergissmeinnicht/application';
import { createJournalRepository } from '@vergissmeinnicht/database';
import { dirname, join } from 'node:path';
import {
  emailReminderNotifier,
  systemClock,
  telegramReminderNotifier,
  createPreviewQueue,
  createTextRecognizer,
  type TextRecognitionUseCaseDeps,
  type AiAssistantsDeps,
  type SuggestionDeps,
  type TextRecognizer,
  type AccountAdminDeps,
  type DocumentExportDeps,
  type DocumentFileDeps,
  type StorageDeps,
  type LinkDeps,
  type ContactDeps,
  type MaintenanceDeps,
  type EquipmentDeps,
  type InstanceSettingsDeps,
  type PreferencesDeps,
  type AvatarDeps,
  type PlacesDeps,
  type TodayLayoutDeps,
  type WeatherDeps,
  type WorkspaceBackupDeps,
  createBackupRunner,
  createWeatherService,
  cachedGazetteWeatherSources,
  type HistoryDeps,
  type ImageDeps,
  type InvitationDeps,
  type KnotDeps,
  type ListDeps,
  type ProcedureDeps,
  type HomeDeps,
  type CalendarFeedDeps,
  type TodayDeps,
  type NotificationDeps,
  type ReminderDeps,
  type RunDeps,
  type ScheduleDeps,
  type MfaDeps,
  type RecoveryDeps,
  type UserRepository,
  type WorkspaceDeps,
} from '@vergissmeinnicht/application';
import {
  commonPasswords,
  createAuth,
  createSecretBox,
  invitationTokens,
  passwordHasher,
  recoveryCodes,
  totpAlgorithm,
  type Auth,
} from '@vergissmeinnicht/auth';
import {
  accounts,
  createAccountAdminRepository,
  createAccountRecoveryRepository,
  createAuditHistory,
  createCredentialRepository,
  createDocumentFileRepository,
  createDocumentRepository,
  createDocumentTextRepository,
  createAiAssistantsRepository,
  createStorageRepository,
  createLinkRepository,
  createContactRepository,
  createMaintenanceRepository,
  createEquipmentRepository,
  createImageRepository,
  createInstanceSettingsRepository,
  createInvitationRepository,
  createKnotRepository,
  createCalendarFeedRepository,
  createListRepository,
  createMfaChallengeRepository,
  createPreferencesRepository,
  createAvatarRepository,
  createPlacesRepository,
  createTodayLayoutRepository,
  createWeatherSettingsRepository,
  createWeatherCredentialRepository,
  createWeatherHistoryRepository,
  createBackupJobRepository,
  createServerWeatherSettingsRepository,
  createProcedureRepository,
  createRateLimitCounter,
  createNotificationPreferencesRepository,
  createNotificationProviderRepository,
  createProcedureActivityRepository,
  createReminderQueue,
  createRunRepository,
  createScheduleRepository,
  createSecurityEventLog,
  createSecurityEventReader,
  createTelegramRepository,
  createTotpRepository,
  createUserRepository,
  createWorkspaceRepository,
  createWorkspaceToolRepository,
  createTodayRepository,
  migrationStatus,
  sessions,
  users,
  verifications,
  type AppDatabase,
  type RateLimitCounter,
  type SecurityEventLog,
} from '@vergissmeinnicht/database';
import { canAuthenticate, type UserId } from '@vergissmeinnicht/domain';
import { createSmtpEmailSender } from '@vergissmeinnicht/email';
import { convertWebpToPng, createDocumentFileProcessor, createDocumentFileStore, createDocumentWorker, createFileMediaStore, createSharpAvatarProcessor, createSharpImageProcessor, createSharpPlaceBackgroundProcessor, createTextExtractor } from '@vergissmeinnicht/media';
import { createTelegramBotApi } from '@vergissmeinnicht/notifications';
import { createWorkspaceBackupStore } from './workspace-backup/workspace-backup-store.ts';
import { createAiBackupService, type AiBackupService } from './mcp/safety-backup.ts';
import { createGazetteWeatherSources, createMeteomatics, createMetNorway, createOpenMeteo, createOpenWeather, metUserAgent } from '@vergissmeinnicht/weather';
import type { Fetch } from '@vergissmeinnicht/outbound';
import { createRunChangeHub, type RunChangeHub } from '@vergissmeinnicht/realtime';
import type { FastifyBaseLogger } from 'fastify';
import type { AppConfig } from './config/index.ts';
import type { RunEventsOptions } from './http/run-events.ts';

/** Attachment deps for delegated (MCP) uploads, which may convert a still WebP to PNG first. */
export type DelegatedAttachmentDeps = AttachmentDeps & {
  repository: ReturnType<typeof createAttachmentRepository>;
  convertWebp: (input: Uint8Array) => Promise<Uint8Array>;
};
/** Everything the HTTP layer needs. Built once per process by the composition root. */
export interface AppServices {
  readonly publicOrigin: string;
  readonly ask:AskDeps;
  readonly mcpEnabled:boolean;
  readonly chatGptFileSource: ChatGptFileSource;
  /** Exact extra ChatGPT file hosts: MCP_CHATGPT_FILE_HOSTS plus hosts a server admin allowed (36.25). */
  readonly chatGptFileHosts: () => readonly string[];
  readonly mcpFileHosts: ReturnType<typeof createMcpFileHostRepository>;
  /** AI safety backups before MCP changes (48.1). */
  readonly aiBackups: AiBackupService;
  readonly mcp:ReturnType<typeof createMcpRepository>;
  /** Offered to every user via `GET /api/about` (AGPL-3.0 §13). */
  readonly sourceCodeUrl: string;
  readonly auth: Auth;
  readonly sessionAccess: ReturnType<typeof createSessionAccess>;
  readonly users: UserRepository;
  readonly invitations: InvitationDeps;
  readonly mfa: MfaDeps;
  readonly recovery: RecoveryDeps;
  readonly accounts: AccountAdminDeps;
  readonly progress: ProgressRepository;
  readonly preferences: PreferencesDeps;
  /** Profile pictures (section 29). */
  readonly avatars: AvatarDeps;
  /** Places (section 30): personal look and background photo per Workspace. */
  readonly places: PlacesDeps;
  readonly todayLayouts: TodayLayoutDeps;
  readonly weather: WeatherDeps;
  readonly workspaceBackups: WorkspaceBackupDeps;
  /** Section 18: runs queued backup jobs in this process (woken on request and by a timer). */
  readonly backupRunner: ReturnType<typeof createBackupRunner>;
  /** Settings of this server (footer), changed by server admins. */
  readonly instanceSettings: InstanceSettingsDeps;
  readonly workspaces: WorkspaceDeps;
  readonly procedures: ProcedureDeps;
  readonly runs: RunDeps;
  /** Scheduled Procedures (13.4); starting one needs the Run dependencies as well. */
  readonly schedules: ScheduleDeps & RunDeps;
  readonly knots: KnotDeps;
  readonly calendarFeeds: CalendarFeedDeps;
  /** Lists (grocery lists) of a Workspace (15.3). */
  readonly lists: ListDeps;
  readonly history: HistoryDeps;
  /** Instruction images (14.3): metadata in SQLite, files under `mediaPath`. */
  readonly images: ImageDeps;
  /** The combined storage of a Workspace: usage by tool, ceiling and own limit (16.4). */
  readonly storage: StorageDeps;
  /** Links between Documents and Procedures, Schedules and Runs (16.5). */
  readonly links: LinkDeps;
  /** Contacts of a Workspace (16.6): people and organisations — not Users. */
  readonly contacts: ContactDeps;
  /** MaintenanceRecords of a Workspace (16.7). */
  readonly maintenance: MaintenanceDeps;
  readonly equipment: EquipmentDeps;
  readonly recipes: RecipeDeps;
  /** The Daily Planet editions and settings (43). */
  readonly gazette: GazetteDeps;
  readonly placesMap: MapDeps;
  readonly mapAddressSearch: ReturnType<typeof createAddressSearch>;
  readonly mapMedia: ReturnType<typeof createMapMediaRepository>;
  readonly mapAttachments: Record<'cover' | 'visit', AttachmentDeps>;
  readonly listAttachments: DelegatedAttachmentDeps;
  readonly recipeAttachments: DelegatedAttachmentDeps;
  readonly bring: BringDeps;
  readonly attachments:AttachmentDeps;
  readonly attachmentAdmin:ReturnType<typeof createAttachmentAdmin>;
  readonly journal: JournalDeps;
  /** Files of Documents (16.1): metadata in SQLite, originals and previews under `documentsPath`. */
  readonly documentFiles: DocumentFileDeps;
  /** Folders, Documents, document types and the Workspace's optional tools (16.2). */
  readonly documents: DocumentExportDeps;
  /** Text recognition of document files (16.9): Retry and the Workspace switch. */
  readonly textRecognition: TextRecognitionUseCaseDeps;
  readonly aiAssistants: AiAssistantsDeps;
  /** Suggestions from recognised text (16.9 task 5). */
  readonly suggestions: SuggestionDeps;
  /** The background text recognizer; the server wakes it periodically for retries that became due. */
  readonly recognizer: TextRecognizer;
  /** Stops the document and OCR worker threads and waits for running previews (shutdown, tests). */
  readonly closeDocumentFiles: () => Promise<void>;
  /** Notification providers, a person's reminder settings and Telegram pairing (13.6–13.8). */
  readonly notifications: NotificationDeps;
  /** The reminder dispatcher (13.5), run by the in-process scheduler. */
  readonly reminders: ReminderDeps;
  /** Home, Procedure cards and personal pins (13.9–13.13). */
  readonly home: HomeDeps;
  readonly today: TodayDeps;
  /** In-process fan-out of committed Run changes to SSE subscribers. */
  readonly runChanges: RunChangeHub;
  /** Stream timing overrides (tests). */
  readonly runEvents?: RunEventsOptions | undefined;
  readonly securityEvents: SecurityEventLog;
  /** Persistent counters for the security-sensitive rate limits (Step 2.9). */
  readonly rateLimits: RateLimitCounter;
  /** Readiness: the database answers and every shipped migration is applied. Never throws. */
  readonly readiness: () => { readonly ready: boolean; readonly reason?: 'database_unavailable' | 'migrations_pending' | 'database_newer' };
  /** `Secure` + `__Secure-` cookies (production). */
  readonly secureCookies: boolean;
}

/** Composition root: wires infrastructure adapters into application use-case dependencies. */
export function invitationDeps(config: AppConfig, database: AppDatabase): InvitationDeps {
  return {
    users: createUserRepository(database),
    invitations: createInvitationRepository(database),
    tokens: invitationTokens,
    passwords: passwordHasher,
    commonPasswords,
    email: createSmtpEmailSender(config.smtp),
    clock: systemClock,
    publicOrigin: config.publicOrigin,
    invitationTtlHours: config.invitationTtlHours,
  };
}

/** `weatherFetch`: replaces the network for weather providers (tests never reach a provider). */
export function createServices(config: AppConfig, database: AppDatabase, overrides: { readonly askProvider?: AskProvider; readonly mapAddressFetch?: typeof fetch; readonly weatherFetch?: Fetch | undefined; readonly chatGptFileSource?: ChatGptFileSource; readonly aiBackups?: { readonly dir: string; readonly write: (target: string, now: Date) => Promise<void> } } = {}) {

  // Weather (19.4): one forecast cache per server process, shared by every request.
  const serverWeather = createServerWeatherSettingsRepository(database);
  const mcpFileHosts = createMcpFileHostRepository(database);
  // Read per transfer, so a host allowed in Server admin works on the next try without a restart.
  const chatGptFileHosts = () => [...config.chatGptFileHosts, ...mcpFileHosts.allowedHosts()];
  const chatGptFileSource = overrides.chatGptFileSource ?? createChatGptFileSource(undefined, undefined, chatGptFileHosts);
  const weatherFetch = overrides.weatherFetch;
  const openMeteo = createOpenMeteo({ fetch: weatherFetch });
  const weatherService = createWeatherService({
    providers: [
      openMeteo,
      createMetNorway({ fetch: weatherFetch, userAgent: async () => metUserAgent((await serverWeather.get()).metContact, config.appVersion) }),
      // Optional, only with credentials (19.4b): never needed for weather to work.
      createOpenWeather({ fetch: weatherFetch }),
      createMeteomatics({ fetch: weatherFetch }),
    ],
    models: openMeteo,
    geocoder: openMeteo,
    clock: systemClock,
  });
  // The Daily Planet's own weather sources (43.7): shared cache and call ceiling for the whole server.
  const gazetteWeatherSources = cachedGazetteWeatherSources(createGazetteWeatherSources({ fetch: weatherFetch, userAgent: async () => metUserAgent((await serverWeather.get()).metContact, config.appVersion) }), systemClock);
  const gazetteWeatherLog = createGazetteWeatherLogRepository(database);
  // Without a logger (CLI), Better Auth warnings and errors go to stderr.
  return (logger?: FastifyBaseLogger): AppServices => {
    const userRepository = createUserRepository(database);
    const securityEvents = createSecurityEventLog(database);
    const auth = createAuth({
      db: database.db,
      schema: { users, sessions, accounts, verifications },
      secret: config.authSecret.reveal(),
      publicOrigin: config.publicOrigin,
      secureCookies: config.mode === 'production',
      canStartSession: async (userId) => {
        const user = await userRepository.findById(userId as UserId);
        return user !== undefined && canAuthenticate(user);
      },
      log: (level, message) => {
        if (logger !== undefined) logger[level]({ component: 'better-auth' }, message);
        else if (level === 'warn' || level === 'error') console.error(message);
      },
    });
    const mfa: MfaDeps = {
      users: userRepository,
      totp: createTotpRepository(database),
      challenges: createMfaChallengeRepository(database),
      secretBox: createSecretBox(config.dataEncryptionKey.reveal()),
      algorithm: totpAlgorithm,
      recoveryCodes,
      challengeTokens: invitationTokens,
      passwords: {
        verify: async (userId, password) => (await auth.api.checkPassword({ body: { userId, password } })).valid,
      },
      clock: systemClock,
    };
    const invitations = invitationDeps(config, database);
    const recovery: RecoveryDeps = {
      users: userRepository,
      recoveries: createAccountRecoveryRepository(database),
      credentials: createCredentialRepository(database),
      mfa,
      tokens: invitationTokens,
      passwordHasher,
      commonPasswords,
      email: invitations.email,
      clock: systemClock,
      publicOrigin: config.publicOrigin,
    };
    const notificationPreferences = createNotificationPreferencesRepository(database);
    const notifications: NotificationDeps = {
      providers: createNotificationProviderRepository(database),
      preferences: notificationPreferences,
      telegram: createTelegramRepository(database),
      telegramApi: createTelegramBotApi(),
      secretBox: mfa.secretBox,
      tokens: invitationTokens,
      email: invitations.email,
      emailConfigured: true,
      clock: systemClock,
    };
    const reminders: ReminderDeps = {
      queue: createReminderQueue(database),
      notifiers: [emailReminderNotifier(notifications, new URL(config.publicOrigin).hostname), telegramReminderNotifier(notifications)],
      clock: systemClock,
      publicOrigin: config.publicOrigin,
    };
    const scheduleRepository = createScheduleRepository(database);
    const runChanges = createRunChangeHub();
    const runs: RunDeps = { workspaces: createWorkspaceRepository(database), runs: createRunRepository(database), clock: systemClock, changes: runChanges };
    const workspaceDeps: WorkspaceDeps = {
      users: userRepository,
      workspaces: createWorkspaceRepository(database),
      clock: systemClock,
    };
    const settingsRepository = createInstanceSettingsRepository(database);
    const tools = createWorkspaceToolRepository(database);
    // One MuPDF thread for previews and embedded text: PDFs are parsed in one place (16.1, 16.9).
    const pdfWorker = createDocumentWorker();
    const documentProcessor = createDocumentFileProcessor({ pdfWorker });
    const attachmentStorage=createAttachmentStore(join(dirname(config.documentsPath),'attachments'));
    const recipeAttachments={repository:createAttachmentRepository(database,recipeAttachmentPolicy),store:attachmentStorage,processor:attachmentStorage,convertWebp:convertWebpToPng};
    const documentFiles = {
      files: createDocumentFileRepository(database),
      store: createDocumentFileStore(config.documentsPath),
      processor: documentProcessor,
      clock: systemClock,
    };
    const textExtractor = createTextExtractor({ pdf: pdfWorker, tessdataPath: config.tessdataPath });
    const texts = createDocumentTextRepository(database);
    const recognizer = createTextRecognizer({
      texts,
      store: documentFiles.store,
      extractor: textExtractor,
      clock: systemClock,
      // The error type and code only: a parser's message could quote a file.
      onError: (error) => logger?.warn({ err: { type: (error as Error).name, code: (error as { code?: unknown }).code } }, 'text recognition failed'),
    });
    const previews = createPreviewQueue({
      ...documentFiles,
      // The error type only: a parser's message could quote a file.
      onError: (error) => logger?.error({ err: { type: (error as Error).name } }, 'document preview failed'),
    });
    // Workspace backups (section 18): packages in the data volume next to documents/ (`/data/workspace-backups`).
    // A restore (18b) checks originals with the same processor as uploads and writes them to the same stores.
    const workspaceBackups: WorkspaceBackupDeps = {
      workspaces: createWorkspaceRepository(database),
      backupJobs: createBackupJobRepository(database),
      backupStore: createWorkspaceBackupStore({
        database,
        root: join(dirname(config.documentsPath), 'workspace-backups'),
        documentsPath: config.documentsPath,
        mediaPath: config.mediaPath,
        appVersion: config.appVersion,
        restore: {
          database,
          processor: documentProcessor,
          documents: documentFiles.store,
          images: createFileMediaStore(config.mediaPath),
          afterRestore: () => {
            void previews.resume();
            recognizer.wake();
          },
        },
      }),
      clock: systemClock,
    };
    // The error type only: a message could quote a file or a record of a package.
    const backupRunner = createBackupRunner(workspaceBackups, { onError: (error) => logger?.error({ err: { type: (error as Error).name, code: (error as { code?: unknown }).code } }, 'workspace backup job failed') });
    const homeDeps: HomeDeps = {
      workspaces: runs.workspaces,
      procedures: createProcedureRepository(database),
      activity: createProcedureActivityRepository(database),
      schedules: scheduleRepository,
      runs: runs.runs,
      settings: createInstanceSettingsRepository(database),
      clock: systemClock,
    };
    return {
      publicOrigin: config.publicOrigin,
      chatGptFileSource,
      chatGptFileHosts,
      mcpFileHosts,
      // AI safety backups (48.1): whole-server backups next to the scheduled ones, restorable with `restore`.
      aiBackups: createAiBackupService({
        dir: overrides.aiBackups?.dir ?? join(dirname(config.databasePath), 'backups'),
        intervalMinutes: config.aiBackup.intervalMinutes,
        keep: config.aiBackup.keep,
        write: overrides.aiBackups?.write ?? (async (target, now) => void (await backupDatabase(config.databasePath, target, { now, mediaPath: config.mediaPath, documentsPath: config.documentsPath }))),
        onError: (error) => logger?.error({ err: { type: (error as Error).name, message: (error as Error).message } }, 'AI safety backup failed'),
      }),
      ask:{repo:createAskRepository(database),provider:overrides.askProvider??createAskOpenAI(config.askKey),journal:{workspaces:workspaceDeps.workspaces,users:userRepository,tools,journal:createJournalRepository(database),clock:systemClock},recipes:{workspaces:workspaceDeps.workspaces,users:userRepository,tools,recipes:createRecipeRepository(database),clock:systemClock}},

      mcpEnabled:config.mcpEnabled,
      mcp:createMcpRepository(database,config.publicOrigin+'/mcp'),
      sourceCodeUrl: config.sourceCodeUrl,
      auth,
      sessionAccess: createSessionAccess(database),
      users: userRepository,
      invitations,
      mfa,
      recovery,
      accounts: {
        accounts: createAccountAdminRepository(database),
        securityEvents: createSecurityEventReader(database),
        mfa,
        clock: systemClock,
      },
      progress: createProgressRepository(database),
      preferences: { preferences: createPreferencesRepository(database), workspaces: createWorkspaceRepository(database), clock: systemClock },
      avatars: { avatars: createAvatarRepository(database), processor: createSharpAvatarProcessor(), workspaces: createWorkspaceRepository(database), clock: systemClock },
      places: { places: createPlacesRepository(database), processor: createSharpPlaceBackgroundProcessor(), workspaces: createWorkspaceRepository(database), clock: systemClock },
      todayLayouts: { todayLayouts: createTodayLayoutRepository(database), clock: systemClock },
      workspaceBackups,
      backupRunner,
      weather: {
        workspaces: workspaceDeps.workspaces,
        users: workspaceDeps.users,
        weatherSettings: createWeatherSettingsRepository(database),
        serverWeather,
        weather: weatherService,
        credentials: createWeatherCredentialRepository(database),
        history: createWeatherHistoryRepository(database),
        // The same secret box as TOTP seeds and the Telegram token (DATA_ENCRYPTION_KEY); production refuses to start without the key.
        secrets: createSecretBox(config.dataEncryptionKey.reveal()),
        clock: systemClock,
      },
      instanceSettings: { settings: createInstanceSettingsRepository(database), clock: systemClock },
      workspaces: workspaceDeps,
      procedures: { workspaces: workspaceDeps.workspaces, procedures: createProcedureRepository(database), clock: systemClock },
      runs,
      schedules: { ...runs, schedules: scheduleRepository, notificationPreferences },
      today: { workspaces: workspaceDeps.workspaces, progress: createTodayRepository(database), clock: systemClock },
      home: homeDeps,
      calendarFeeds: { home: homeDeps, users: userRepository, feeds: createCalendarFeedRepository(database), tokens: invitationTokens },
      notifications,
      reminders,
      runChanges,
      knots: { workspaces: workspaceDeps.workspaces, knots: createKnotRepository(database), tokens: invitationTokens, clock: systemClock },
      lists: { workspaces: workspaceDeps.workspaces, lists: createListRepository(database), clock: systemClock },
      history: { workspaces: workspaceDeps.workspaces, history: createAuditHistory(database) },
      images: {
        workspaces: workspaceDeps.workspaces,
        images: createImageRepository(database),
        store: createFileMediaStore(config.mediaPath),
        processor: createSharpImageProcessor(),
        clock: systemClock,
      },
      documentFiles: {
        ...documentFiles,
        workspaces: workspaceDeps.workspaces,
        tools,
        previews,
        recognizer,
        policy: async () => {
          const settings = await settingsRepository.get();
          return { maxFileBytes: settings.documentMaxFileBytes, formats: settings.documentFormats };
        },
      },
      storage: { workspaces: workspaceDeps.workspaces, storage: createStorageRepository(database), clock: systemClock },
      links: { workspaces: workspaceDeps.workspaces, tools, links: createLinkRepository(database), clock: systemClock },
      contacts: { workspaces: workspaceDeps.workspaces, tools, contacts: createContactRepository(database), clock: systemClock },
      recipes: { workspaces: workspaceDeps.workspaces, users: createUserRepository(database), tools, recipes: createRecipeRepository(database), clock: systemClock },
      mapMedia: createMapMediaRepository(database),
      mapAttachments: {
        cover: { repository: createAttachmentRepository(database, mapAttachmentPolicy('cover')), store: attachmentStorage, processor: attachmentStorage },
        visit: { repository: createAttachmentRepository(database, mapAttachmentPolicy('visit')), store: attachmentStorage, processor: attachmentStorage },
      },
      mapAddressSearch: createAddressSearch(overrides.mapAddressFetch ?? globalThis.fetch),
      placesMap: { workspaces: workspaceDeps.workspaces, tools, clock: systemClock, map: createMapRepository(database) },
      gazette: { headerProcessor: createSharpPlaceBackgroundProcessor(), workspaces: workspaceDeps.workspaces, users: createUserRepository(database), tools, gazette: createGazetteRepository(database), clock: systemClock, forecast: { sources: gazetteWeatherSources, log: gazetteWeatherLog, weather: weatherService, serverWeather, workspaces: workspaceDeps.workspaces, clock: systemClock } },
      recipeAttachments,
      listAttachments:{repository:createAttachmentRepository(database,listAttachmentPolicy),store:attachmentStorage,processor:attachmentStorage,convertWebp:convertWebpToPng},
      bring: { workspaces: workspaceDeps.workspaces, users: createUserRepository(database), tools, bring: createBringRepository(database), clock: systemClock },
      attachments:{repository:createAttachmentRepository(database,journalAttachmentPolicy),store:attachmentStorage,processor:attachmentStorage},
      attachmentAdmin:createAttachmentAdmin(database),
      journal: { workspaces: workspaceDeps.workspaces, users: createUserRepository(database), tools, journal: createJournalRepository(database), clock: systemClock },
      equipment: { workspaces: workspaceDeps.workspaces, tools, equipment: createEquipmentRepository(database), clock: systemClock },
      maintenance: { workspaces: workspaceDeps.workspaces, tools, maintenance: createMaintenanceRepository(database), clock: systemClock },
      documents: { workspaces: workspaceDeps.workspaces, tools, documents: createDocumentRepository(database), store: documentFiles.store, clock: systemClock },
      textRecognition: { workspaces: workspaceDeps.workspaces, tools, texts, recognizer, clock: systemClock },
      aiAssistants: { workspaces: workspaceDeps.workspaces, aiAssistants: createAiAssistantsRepository(database), clock: systemClock },
      recognizer,
      suggestions: { workspaces: workspaceDeps.workspaces, tools, documents: createDocumentRepository(database), texts, clock: systemClock },
      closeDocumentFiles: async () => {
        await recognizer.stop();
        await previews.idle();
        await textExtractor.close();
        await documentProcessor.close();
      },
      securityEvents,
      rateLimits: createRateLimitCounter(database),
      readiness: () => {
        try {
          const status = migrationStatus(database.sqlite);
          // A newer version migrated the database while this one runs: not ready (start-up refuses it outright).
          if (status.newer) return { ready: false, reason: 'database_newer' };
          return status.pending ? { ready: false, reason: 'migrations_pending' } : { ready: true };
        } catch {
          return { ready: false, reason: 'database_unavailable' };
        }
      },
      secureCookies: config.mode === 'production',
    };
  };
}
