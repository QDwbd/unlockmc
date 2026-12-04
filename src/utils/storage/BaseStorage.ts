export const KEY_PREFIX = 'um.conf.';

export default abstract class BaseStorage {
  protected abstract save<T>(name: string, value: T): Promise<void>;
  protected abstract load<T>(name: string, defaultValue: T): Promise<T>;
  public abstract getAll(): Promise<Record<string, any>>;
  public abstract setAll(obj: Record<string, any>): Promise<void>;
}
