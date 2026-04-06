import { Platform } from 'react-native';
import SmsListener from 'react-native-android-sms-listener';
import { isFinancialSMS } from '../utils/smsGatekeeper';
import { saveRawSMS } from '../db/database';

/**
 * Start listening for incoming SMS messages.
 * Android only — silently no-ops on iOS (no SMS API available).
 *
 * Call this once inside a useEffect at the app root, after
 * READ_SMS / RECEIVE_SMS permissions have been granted.
 *
 * @returns A cleanup function that removes the listener; pass it
 *          as the useEffect return value to avoid memory leaks.
 */
export function startSMSListener(): () => void {
  if (Platform.OS !== 'android') {
    return () => {};
  }

  const subscription = SmsListener.addListener((message) => {
    const body: string = message.body ?? '';

    if (isFinancialSMS(body)) {
      saveRawSMS(body);
      console.log('[SMSListener] Financial SMS saved to DB:', body.slice(0, 60));
    } else {
      console.log('[SMSListener] Non-financial SMS ignored.');
    }
  });

  return () => subscription.remove();
}
