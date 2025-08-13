import axios, { AxiosInstance, AxiosResponse } from 'axios';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import { Asset, AssetType, DataStructure, DataStructureType } from '../../types';
import { Logger } from '../../utils/Logger';
import { OAuthService } from '../auth/OAuthService';

interface QueryOptions {
  page?: number;
  count?: number;
  search?: string;
  orderBy?: string;
  depth?: string;
}

interface AssetCollection {
  elements: Asset[];
  page: number;
  pageSize: number;
  total: number;
}

interface FolderStructure {
  id: string;
  name: string;
  path: string;
  parentId?: string;
  children: FolderStructure[];
}

interface SchemaDefinition {
  type: DataStructureType;
  fields: any[];
  relationships: any[];
}

interface SystemInfo {
  user: any;
  instance: any;
  capabilities: string[];
}

interface RetryConfig {
  maxRetries: number;
  baseDelay: number;
  maxDelay: number;
  backoffFactor: number;
}

export class EloquaApiClient {
  private httpClient: AxiosInstance;
  private oauthService: OAuthService;
  private logger: Logger;
  private rateLimiter: RateLimiterMemory;
  private baseUrl: string;
  private retryConfig: RetryConfig;

  constructor() {
    this.oauthService = new OAuthService();
    this.logger = new Logger('EloquaApiClient');
    this.baseUrl = process.env.ELOQUA_API_BASE_URL || 'https://secure.p01.eloqua.com/api/REST/2.0';
    
    // Rate limiter: 200 requests per minute (Eloqua's typical limit)
    this.rateLimiter = new RateLimiterMemory({
      points: 200,
      duration: 60,
      blockDuration: 60
    });

    this.retryConfig = {
      maxRetries: 3,
      baseDelay: 1000,
      maxDelay: 10000,
      backoffFactor: 2
    };

    this.httpClient = axios.create({
      baseURL: this.baseUrl,
      timeout: 30000,
      headers: {
        'Content-Type': 'application/json'
      }
    });

    this.setupInterceptors();
  }

  async initialize(): Promise<void> {
    await this.oauthService.initialize();
    await this.setupAuthentication();
  }

  private async setupAuthentication(): Promise<void> {
    const tokens = await this.oauthService.getStoredTokens();
    if (!tokens) {
      throw new Error('No authentication tokens available');
    }

    this.httpClient.defaults.headers.common['Authorization'] = `Bearer ${tokens.accessToken}`;
  }

  private setupInterceptors(): void {
    // Request interceptor for rate limiting
    this.httpClient.interceptors.request.use(async (config) => {
      try {
        await this.rateLimiter.consume(1);
        this.logger.debug('API request within rate limit', { url: config.url });
        return config;
      } catch (rateLimitError) {
        this.logger.warn('Rate limit exceeded, waiting', { url: config.url });
        throw new Error('Rate limit exceeded');
      }
    });

    // Response interceptor for error handling and token refresh
    this.httpClient.interceptors.response.use(
      (response) => response,
      async (error) => {
        const originalRequest = error.config;

        // Handle 401 Unauthorized - try to refresh token
        if (error.response?.status === 401 && !originalRequest._retry) {
          originalRequest._retry = true;

          try {
            const tokens = await this.oauthService.getStoredTokens();
            if (tokens) {
              const newTokens = await this.oauthService.refreshToken(tokens.refreshToken);
              this.httpClient.defaults.headers.common['Authorization'] = `Bearer ${newTokens.accessToken}`;
              originalRequest.headers['Authorization'] = `Bearer ${newTokens.accessToken}`;
              
              return this.httpClient(originalRequest);
            }
          } catch (refreshError) {
            this.logger.error('Token refresh failed', refreshError);
            throw refreshError;
          }
        }

        // Handle rate limiting (429)
        if (error.response?.status === 429) {
          const retryAfter = error.response.headers['retry-after'];
          const delay = retryAfter ? parseInt(retryAfter) * 1000 : this.retryConfig.baseDelay;
          
          this.logger.warn('API rate limited, retrying after delay', { delay, url: originalRequest.url });
          await this.sleep(delay);
          
          return this.httpClient(originalRequest);
        }

        return Promise.reject(error);
      }
    );
  }

  async getAssets(type: AssetType, options: QueryOptions = {}): Promise<AssetCollection> {
    try {
      const endpoint = this.getAssetEndpoint(type);
      const params = this.buildQueryParams(options);

      const response = await this.executeWithRetry(() => 
        this.httpClient.get(endpoint, { params })
      );

      const assets = this.transformAssetsResponse(response.data, type);

      this.logger.info('Assets retrieved successfully', {
        type,
        count: assets.elements.length,
        page: assets.page
      });

      return assets;
    } catch (error) {
      this.logger.error(`Failed to get assets of type: ${type}`, error);
      throw error;
    }
  }

  async getFolders(type: AssetType): Promise<FolderStructure> {
    try {
      const endpoint = this.getFolderEndpoint(type);
      
      const response = await this.executeWithRetry(() =>
        this.httpClient.get(endpoint, {
          params: { depth: 'complete' }
        })
      );

      const folderStructure = this.transformFolderResponse(response.data);

      this.logger.info('Folder structure retrieved', {
        type,
        rootFolders: folderStructure.children.length
      });

      return folderStructure;
    } catch (error) {
      this.logger.error(`Failed to get folder structure for type: ${type}`, error);
      throw error;
    }
  }

  async getDataStructure(type: DataStructureType): Promise<SchemaDefinition> {
    try {
      const endpoint = this.getDataStructureEndpoint(type);
      
      const response = await this.executeWithRetry(() =>
        this.httpClient.get(endpoint)
      );

      const schema = this.transformDataStructureResponse(response.data, type);

      this.logger.info('Data structure retrieved', {
        type,
        fieldCount: schema.fields.length
      });

      return schema;
    } catch (error) {
      this.logger.error(`Failed to get data structure for type: ${type}`, error);
      throw error;
    }
  }

  async getSystemInfo(): Promise<SystemInfo> {
    try {
      const [userResponse, instanceResponse] = await Promise.all([
        this.executeWithRetry(() => this.httpClient.get('/system/user')),
        this.executeWithRetry(() => this.httpClient.get('/system/instance'))
      ]);

      const systemInfo: SystemInfo = {
        user: userResponse.data,
        instance: instanceResponse.data,
        capabilities: this.extractCapabilities(userResponse.data, instanceResponse.data)
      };

      this.logger.info('System info retrieved', {
        userId: systemInfo.user.id,
        instanceName: systemInfo.instance.name
      });

      return systemInfo;
    } catch (error) {
      this.logger.error('Failed to get system info', error);
      throw error;
    }
  }

  async getAllAssets(assetTypes: AssetType[]): Promise<Map<AssetType, AssetCollection>> {
    const results = new Map<AssetType, AssetCollection>();

    for (const type of assetTypes) {
      try {
        let allAssets: Asset[] = [];
        let page = 1;
        let hasMore = true;

        while (hasMore) {
          const collection = await this.getAssets(type, { 
            page, 
            count: 1000 // Maximum page size
          });

          allAssets = allAssets.concat(collection.elements);
          
          hasMore = collection.elements.length === collection.pageSize;
          page++;

          // Log progress
          this.logger.info(`Retrieved assets page ${page - 1}`, {
            type,
            pageSize: collection.elements.length,
            totalSoFar: allAssets.length
          });
        }

        results.set(type, {
          elements: allAssets,
          page: 1,
          pageSize: allAssets.length,
          total: allAssets.length
        });

      } catch (error) {
        this.logger.error(`Failed to retrieve all assets for type: ${type}`, error);
        // Continue with other types even if one fails
        results.set(type, {
          elements: [],
          page: 1,
          pageSize: 0,
          total: 0
        });
      }
    }

    return results;
  }

  private async executeWithRetry<T>(operation: () => Promise<AxiosResponse<T>>): Promise<AxiosResponse<T>> {
    let lastError: any;

    for (let attempt = 1; attempt <= this.retryConfig.maxRetries; attempt++) {
      try {
        return await operation();
      } catch (error) {
        lastError = error;

        if (attempt === this.retryConfig.maxRetries) {
          break;
        }

        if (this.shouldRetry(error)) {
          const delay = Math.min(
            this.retryConfig.baseDelay * Math.pow(this.retryConfig.backoffFactor, attempt - 1),
            this.retryConfig.maxDelay
          );

          this.logger.warn(`Request failed, retrying in ${delay}ms`, {
            attempt,
            error: error.message,
            status: error.response?.status
          });

          await this.sleep(delay);
        } else {
          break;
        }
      }
    }

    throw lastError;
  }

  private shouldRetry(error: any): boolean {
    // Retry on network errors, timeouts, and certain HTTP status codes
    const retryableStatuses = [408, 429, 502, 503, 504];
    
    if (error.code === 'ECONNRESET' || error.code === 'ETIMEDOUT') {
      return true;
    }

    if (error.response?.status && retryableStatuses.includes(error.response.status)) {
      return true;
    }

    return false;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  private getAssetEndpoint(type: AssetType): string {
    const endpoints: Record<AssetType, string> = {
      [AssetType.EMAIL]: '/assets/emails',
      [AssetType.LANDING_PAGE]: '/assets/landingPages',
      [AssetType.FORM]: '/assets/forms',
      [AssetType.IMAGE]: '/assets/images',
      [AssetType.CAMPAIGN]: '/assets/campaigns',
      [AssetType.PROGRAM]: '/assets/programs',
      [AssetType.SEGMENT]: '/assets/segments',
      [AssetType.CONTACT_LIST]: '/assets/contactLists'
    };
    return endpoints[type];
  }

  private getFolderEndpoint(type: AssetType): string {
    const endpoints: Record<AssetType, string> = {
      [AssetType.EMAIL]: '/assets/email/folders',
      [AssetType.LANDING_PAGE]: '/assets/landingPage/folders',
      [AssetType.FORM]: '/assets/form/folders',
      [AssetType.IMAGE]: '/assets/image/folders',
      [AssetType.CAMPAIGN]: '/assets/campaign/folders',
      [AssetType.PROGRAM]: '/assets/program/folders',
      [AssetType.SEGMENT]: '/assets/segment/folders',
      [AssetType.CONTACT_LIST]: '/assets/contactList/folders'
    };
    return endpoints[type];
  }

  private getDataStructureEndpoint(type: DataStructureType): string {
    const endpoints: Record<DataStructureType, string> = {
      [DataStructureType.CONTACT]: '/assets/contact/fields',
      [DataStructureType.ACCOUNT]: '/assets/account/fields',
      [DataStructureType.CUSTOM_OBJECT]: '/assets/customObjects'
    };
    return endpoints[type];
  }

  private buildQueryParams(options: QueryOptions): Record<string, any> {
    const params: Record<string, any> = {};

    if (options.page) params.page = options.page;
    if (options.count) params.count = options.count;
    if (options.search) params.search = options.search;
    if (options.orderBy) params.orderBy = options.orderBy;
    if (options.depth) params.depth = options.depth;

    return params;
  }

  private transformAssetsResponse(data: any, type: AssetType): AssetCollection {
    const elements = (data.elements || []).map((item: any) => this.transformAsset(item, type));
    
    return {
      elements,
      page: data.page || 1,
      pageSize: data.pageSize || elements.length,
      total: data.total || elements.length
    };
  }

  private transformAsset(item: any, type: AssetType): Asset {
    return {
      id: item.id?.toString() || '',
      name: item.name || '',
      type,
      folderId: item.folderId?.toString(),
      folderPath: item.folderPath || '',
      createdAt: new Date(item.createdAt || Date.now()),
      updatedAt: new Date(item.updatedAt || Date.now()),
      createdBy: item.createdBy || '',
      status: item.currentStatus || 'active',
      metadata: {
        ...item,
        originalType: type
      },
      dependencies: this.extractDependencies(item)
    };
  }

  private transformFolderResponse(data: any): FolderStructure {
    return {
      id: data.id?.toString() || 'root',
      name: data.name || 'Root',
      path: data.fullPath || '/',
      parentId: data.parentId?.toString(),
      children: (data.childFolders || []).map((folder: any) => this.transformFolderResponse(folder))
    };
  }

  private transformDataStructureResponse(data: any, type: DataStructureType): SchemaDefinition {
    return {
      type,
      fields: data.elements || data.fields || [],
      relationships: data.relationships || []
    };
  }

  private extractCapabilities(userData: any, instanceData: any): string[] {
    const capabilities: string[] = [];
    
    if (userData.permissions) {
      capabilities.push(...userData.permissions);
    }
    
    if (instanceData.features) {
      capabilities.push(...instanceData.features);
    }

    return capabilities;
  }

  private extractDependencies(item: any): string[] {
    const dependencies: string[] = [];
    
    // Extract dependencies from various asset properties
    if (item.dependencies) {
      dependencies.push(...item.dependencies);
    }
    
    if (item.referencedAssets) {
      dependencies.push(...item.referencedAssets.map((ref: any) => ref.id?.toString()).filter(Boolean));
    }

    return dependencies;
  }
}