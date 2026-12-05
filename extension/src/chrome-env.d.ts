declare namespace chrome {
  namespace runtime {
    const onMessage: {
      addListener(
        callback: (
          message: any,
          sender: { tab?: { id?: number } },
          sendResponse: (response?: any) => void,
        ) => boolean | void,
      ): void;
    };
    function sendMessage(message: any): Promise<any>;
  }

  namespace cookies {
    interface Cookie {
      name: string;
      value: string;
    }
    function getAll(details: { domain: string }): Promise<Cookie[]>;
  }

  namespace alarms {
    const onAlarm: {
      addListener(callback: (alarm: { name: string }) => void): void;
    };
    function create(name: string, alarmInfo: { periodInMinutes: number }): void;
    function clear(name: string): Promise<boolean>;
  }

  namespace storage {
    const local: {
      get(keys: string[]): Promise<Record<string, any>>;
      set(items: Record<string, any>): Promise<void>;
    };
  }

  namespace tabs {
    interface Tab {
      id?: number;
      url?: string;
      status?: string;
    }
    function query(queryInfo: { url?: string | string[] }): Promise<Tab[]>;
    function create(createProperties: { url: string; active?: boolean }): Promise<Tab>;
    function update(tabId: number, updateProperties: { url?: string }): Promise<Tab>;
    function sendMessage(tabId: number, message: any): Promise<any>;
  }
}
