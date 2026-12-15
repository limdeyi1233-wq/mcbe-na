// Form builders that record what was added and answer show() from a queue of scripted responses.

export const FormCancelationReason = { UserBusy: 'UserBusy', UserClosed: 'UserClosed' };

/** Responses handed out by show(), oldest first. A function receives the form and returns one. */
export const responses = [];
/** Every form shown, in order. */
export const shown = [];

class Form {
  constructor(kind) {
    this.kind = kind;
    this.items = [];
  }
  _add(type, ...args) {
    this.items.push({ type, args });
    return this;
  }
  title(t) {
    this.titleText = t;
    return this;
  }
  body(t) {
    return this._add('body', t);
  }
  async show(player) {
    shown.push({ form: this, player });
    const next = responses.shift();
    if (next === undefined) return { canceled: true, cancelationReason: FormCancelationReason.UserClosed };
    return typeof next === 'function' ? next(this) : next;
  }
}

export class ActionFormData extends Form {
  constructor() {
    super('action');
  }
  button(text, icon) {
    return this._add('button', text, icon);
  }
}

export class MessageFormData extends Form {
  constructor() {
    super('message');
  }
  button1(t) {
    return this._add('button1', t);
  }
  button2(t) {
    return this._add('button2', t);
  }
}

export class ModalFormData extends Form {
  constructor() {
    super('modal');
  }
  toggle(label, options) {
    return this._add('toggle', label, options);
  }
  slider(label, min, max, options) {
    return this._add('slider', label, min, max, options);
  }
  dropdown(label, items, options) {
    return this._add('dropdown', label, items, options);
  }
  textField(label, placeholder, options) {
    return this._add('textField', label, placeholder, options);
  }
  submitButton(t) {
    this.submit = t;
    return this;
  }
}
