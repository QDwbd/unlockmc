export const KEY_PREFIX = 'um.conf.';
const KEY_JOOX_UUID = `${KEY_PREFIX}joox.uuid`;
const KEY_ONLINE_META_ENABLED = `${KEY_PREFIX}online-meta-enabled`;

export default abstract class BaseStorage {
  protected abstract save<T>(name: string, value: T): Promise<void>;
  protected abstract load<T>(name: string, defaultValue: T): Promise<T>;
  public abstract getAll(): Promise<Record<string, any>>;
  public abstract setAll(obj: Record<string, any>): Promise<void>;

  public saveJooxUUID(uuid: string): Promise<void> {
    return this.save(KEY_JOOX_UUID, uuid);
  }

  public loadJooxUUID(defaultValue: string = ''): Promise<string> {
    return this.load(KEY_JOOX_UUID, defaultValue);
  }

  /** 联网补全元信息（封面/曲目信息）开关，默认开启。 */
  public saveOnlineMetaEnabled(enabled: boolean): Promise<void> {
    return this.save(KEY_ONLINE_META_ENABLED, enabled);
  }

  public loadOnlineMetaEnabled(defaultValue: boolean = true): Promise<boolean> {
    return this.load(KEY_ONLINE_META_ENABLED, defaultValue);
  }
}
