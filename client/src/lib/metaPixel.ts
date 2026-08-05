function trackMetaEvent(event: string, params?: Record<string, unknown>) {
  try {
    if (typeof window !== 'undefined' && (window as any).fbq) {
      (window as any).fbq('track', event, params)
    }
  } catch { /* silently ignore if blocked */ }
}

export const metaPixel = {
  viewContent: (name: string, id: string, value?: number) =>
    trackMetaEvent('ViewContent', { content_name: name, content_ids: [id], content_type: 'product', ...(value ? { value, currency: 'KWD' } : {}) }),
  addToCart: (name: string, id: string, value?: number) =>
    trackMetaEvent('AddToCart', { content_name: name, content_ids: [id], content_type: 'product', ...(value ? { value, currency: 'KWD' } : {}) }),
  initiateCheckout: (value: number) =>
    trackMetaEvent('InitiateCheckout', { value, currency: 'KWD' }),
  purchase: (value: number, orderId: string) =>
    trackMetaEvent('Purchase', { value, currency: 'KWD', transaction_id: orderId }),
}
