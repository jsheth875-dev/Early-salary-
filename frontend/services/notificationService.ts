import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

// Configure notification behavior
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

export async function registerForPushNotificationsAsync() {
  let token;

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'default',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FF231F7C',
    });
  }

  if (Device.isDevice) {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    
    if (finalStatus !== 'granted') {
      alert('Failed to get push notification permissions!');
      return;
    }
    
    // Get the push token
    token = (await Notifications.getExpoPushTokenAsync()).data;
    console.log('Push token:', token);
  } else {
    console.log('Must use physical device for Push Notifications');
  }

  return token;
}

// Local notification helpers
export async function scheduleLocalNotification(title: string, body: string, data?: any) {
  await Notifications.scheduleNotificationAsync({
    content: {
      title,
      body,
      data: data || {},
      sound: true,
    },
    trigger: null, // Show immediately
  });
}

// Notification templates for different events
export const NotificationTemplates = {
  expenseApproved: (amount: number) => ({
    title: '✅ Expense Approved!',
    body: `Your expense of ₹${amount.toLocaleString()} has been approved.`,
  }),
  
  expenseRejected: (amount: number) => ({
    title: '❌ Expense Rejected',
    body: `Your expense of ₹${amount.toLocaleString()} was rejected. Please check with your employer.`,
  }),
  
  salaryApproved: (amount: number) => ({
    title: '💰 Salary Advance Approved!',
    body: `Your early salary request of ₹${amount.toLocaleString()} has been approved.`,
  }),
  
  salaryRejected: (amount: number) => ({
    title: '❌ Salary Request Rejected',
    body: `Your salary advance request of ₹${amount.toLocaleString()} was rejected.`,
  }),
  
  voucherIssued: (category: string, amount: number) => ({
    title: '🎁 New Voucher Received!',
    body: `You received a ${category} voucher worth ₹${amount.toLocaleString()}.`,
  }),
  
  voucherExpiring: (category: string, days: number) => ({
    title: '⏰ Voucher Expiring Soon',
    body: `Your ${category} voucher expires in ${days} days. Use it now!`,
  }),
};
