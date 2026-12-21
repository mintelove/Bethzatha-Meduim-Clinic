import SmsLog from '../models/SmsLog.js';

export const getSmsProviderStatus = () => {
  const provider = (process.env.SMS_PROVIDER || 'NONE').trim().toUpperCase();
  const webhookUrl = process.env.SMS_WEBHOOK_URL || '';
  const twilioSid = process.env.TWILIO_ACCOUNT_SID || '';
  const twilioToken = process.env.TWILIO_AUTH_TOKEN || '';
  const twilioFrom = process.env.TWILIO_FROM_NUMBER || '';

  const isConfigured =
    (provider === 'CUSTOM_WEBHOOK' && Boolean(webhookUrl)) ||
    (provider === 'TWILIO' && Boolean(twilioSid && twilioToken && twilioFrom));

  return {
    provider,
    isConfigured,
    senderId: process.env.SMS_SENDER_ID || twilioFrom || 'Betezata',
  };
};

/**
 * Dispatches SMS strictly using configured external gateway environment variables.
 * Never simulates fake delivery when no real SMS gateway is configured.
 */
export const sendClinicSms = async ({
  recipientPhone,
  eventType = 'CLINIC_NOTIFICATION',
  messageBody,
  entityType = '',
  entityId = '',
  triggeredBy = null,
}) => {
  const statusInfo = getSmsProviderStatus();
  const provider = statusInfo.provider;

  if (!statusInfo.isConfigured) {
    const log = await SmsLog.create({
      provider,
      recipientPhone,
      eventType,
      messageBody,
      status: 'SKIPPED_NO_PROVIDER',
      providerResponse: 'SMS provider credentials are not configured in environment.',
      entityType,
      entityId: String(entityId || ''),
      triggeredBy,
    });
    return {
      sent: false,
      configured: false,
      status: log.status,
      message: 'SMS provider is not configured; notification logged as skipped.',
      log: log.toObject(),
    };
  }

  try {
    let responseSummary = '';
    if (provider === 'CUSTOM_WEBHOOK') {
      const headers = { 'Content-Type': 'application/json' };
      if (process.env.SMS_API_KEY) {
        headers.Authorization = `Bearer ${process.env.SMS_API_KEY}`;
      }
      const res = await fetch(process.env.SMS_WEBHOOK_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          to: recipientPhone,
          from: statusInfo.senderId,
          message: messageBody,
          eventType,
        }),
      });
      responseSummary = `HTTP ${res.status}`;
      if (!res.ok) {
        throw new Error(`Gateway returned HTTP ${res.status}`);
      }
    } else if (provider === 'TWILIO') {
      const creds = Buffer.from(
        `${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`
      ).toString('base64');
      const form = new URLSearchParams({
        To: recipientPhone,
        From: process.env.TWILIO_FROM_NUMBER,
        Body: messageBody,
      });
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_ACCOUNT_SID}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${creds}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
        }
      );
      responseSummary = `Twilio HTTP ${res.status}`;
      if (!res.ok) {
        throw new Error(`Twilio returned HTTP ${res.status}`);
      }
    }

    const log = await SmsLog.create({
      provider,
      recipientPhone,
      eventType,
      messageBody,
      status: 'SENT',
      providerResponse: responseSummary,
      entityType,
      entityId: String(entityId || ''),
      triggeredBy,
    });
    return { sent: true, configured: true, status: 'SENT', log: log.toObject() };
  } catch (err) {
    const log = await SmsLog.create({
      provider,
      recipientPhone,
      eventType,
      messageBody,
      status: 'FAILED',
      providerResponse: err.message,
      entityType,
      entityId: String(entityId || ''),
      triggeredBy,
    });
    return { sent: false, configured: true, status: 'FAILED', error: err.message, log: log.toObject() };
  }
};
