declare module "*.webp" { const url: string; export default url; }
declare module "*.jpg" { const url: string; export default url; }
declare module "*.png" { const url: string; export default url; }
declare const __APP_BUILD__: string;
declare module "lunar-javascript" {
  export const Solar: any;
  export const Lunar: any;
}
interface Window {
  oshiHost: {
    request(
      url: string,
      method: string,
      headers: Record<string, string>,
      body?: string,
    ): Promise<{
      status_code: number;
      headers: Record<string, string>;
      body: string;
    }>;
    open(url: string): void;
    download(name: string, data: string, type: string): void;
    retry(): void;
    background?: boolean;
    bridgeState(): string;
    checkBridge(): void;
    confirm(message: string): Promise<boolean>;
    invoke?(tool: string, args: string): Promise<string>;
    keys: Map<string, string>;
    view?: string;
    unmount?(): void;
  };
}
