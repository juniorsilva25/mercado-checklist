/**
 * Serviço de Wake Lock (Manter Tela Acesa durante compras no mercado).
 * Encapsula `navigator.wakeLock` com reaquisição automática em `visibilitychange`
 * e fallback silencioso quando a API não é suportada pelo dispositivo/navegador.
 */
export class WakeLockService {
  /**
   * @param {{ nav?: Navigator, doc?: Document, onChange?: (active: boolean) => void }} [options]
   */
  constructor(options = {}) {
    this._nav = options.nav ?? (typeof navigator !== 'undefined' ? navigator : null);
    this._doc = options.doc ?? (typeof document !== 'undefined' ? document : null);
    this._onChange = typeof options.onChange === 'function' ? options.onChange : null;

    this._sentinel = null;
    this._desiredActive = false;
    this._boundVisibilityHandler = () => {
      if (this._desiredActive && this._doc && this._doc.visibilityState === 'visible') {
        this._acquire();
      }
    };

    if (this._doc && typeof this._doc.addEventListener === 'function') {
      this._doc.addEventListener('visibilitychange', this._boundVisibilityHandler);
    }
  }

  get isSupported() {
    return Boolean(this._nav && this._nav.wakeLock && typeof this._nav.wakeLock.request === 'function');
  }

  get isActive() {
    return Boolean(this._desiredActive && this._sentinel !== null);
  }

  _notify() {
    if (this._onChange) {
      this._onChange(this.isActive);
    }
  }

  async _acquire() {
    if (!this.isSupported) {
      return false;
    }

    try {
      const sentinel = await this._nav.wakeLock.request('screen');
      this._sentinel = sentinel;

      if (sentinel && typeof sentinel.addEventListener === 'function') {
        sentinel.addEventListener('release', () => {
          if (this._sentinel === sentinel) {
            this._sentinel = null;
            this._notify();
          }
        });
      }

      this._notify();
      return true;
    } catch (error) {
      console.warn('Wake Lock não pôde ser ativado:', error);
      this._sentinel = null;
      this._notify();
      return false;
    }
  }

  async enable() {
    this._desiredActive = true;
    if (!this.isSupported) {
      this._desiredActive = false;
      this._notify();
      return false;
    }
    const ok = await this._acquire();
    if (!ok) {
      this._desiredActive = false;
    }
    return ok;
  }

  async disable() {
    this._desiredActive = false;
    if (!this._sentinel) {
      this._notify();
      return true;
    }

    try {
      await this._sentinel.release();
    } catch (error) {
      console.warn('Erro ao liberar Wake Lock:', error);
    } finally {
      this._sentinel = null;
      this._notify();
    }
    return true;
  }

  async toggle() {
    if (this.isActive) {
      await this.disable();
      return false;
    }
    return this.enable();
  }

  destroy() {
    if (this._doc && typeof this._doc.removeEventListener === 'function') {
      this._doc.removeEventListener('visibilitychange', this._boundVisibilityHandler);
    }
    this.disable();
  }
}
