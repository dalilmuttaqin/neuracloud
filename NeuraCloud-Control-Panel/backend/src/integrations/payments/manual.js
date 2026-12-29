/** Transfer manual: customer mengirim bukti, admin memverifikasi. */
export const manual = {
  name: 'manual',
  enabled: (settings) => settings.manualPayment.enabled && settings.manualPayment.accounts.length > 0,
  methods: [{ id: 'manual', label: 'Transfer manual', description: 'Transfer lalu unggah bukti, diverifikasi admin' }],
  async create({ settings }) {
    return { providerReference: null, checkoutUrl: null, instructions: { accounts: settings.manualPayment.accounts, note: settings.manualPayment.note } };
  },
  parseWebhook: () => ({ valid: false }),
  getStatus: async () => ({ status: 'pending' }),
  cancel: async () => {},
};
