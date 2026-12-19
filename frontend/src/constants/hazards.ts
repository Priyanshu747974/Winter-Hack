import type { DetectionCategory, HazardCategory, HazardType, NotifyOn, RiskLevel } from '../api/types';

export const RISK_COLORS: Record<RiskLevel | 'unknown', string> = {
  green: '#22c55e',
  amber: '#f59e0b',
  red: '#ef4444',
  unknown: '#9ca3af',
};

export const RISK_BADGE_CLASSES: Record<RiskLevel | 'unknown', string> = {
  green: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
  amber: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  red: 'bg-red-500/15 text-red-300 border-red-500/35',
  unknown: 'bg-slate-500/15 text-slate-300 border-slate-500/35',
};

export const HAZARD_CATEGORIES: HazardCategory[] = ['fog', 'chill', 'ice', 'snow', 'air'];

export const HAZARD_META: Record<HazardCategory, { labelEn: string; labelHi: string; unit: string }> = {
  fog: { labelEn: 'Fog', labelHi: 'कोहरा', unit: 'visibility' },
  chill: { labelEn: 'Riding Chill', labelHi: 'सर्द हवा', unit: 'wind chill' },
  ice: { labelEn: 'Black Ice', labelHi: 'काली बर्फ', unit: 'surface ice' },
  snow: { labelEn: 'Snow', labelHi: 'बर्फबारी', unit: 'snowfall' },
  air: { labelEn: 'Air Pollution', labelHi: 'वायु प्रदूषण', unit: 'PM2.5' },
};

export const HAZARD_REPORT_TYPES: Array<{ value: HazardType; labelEn: string; labelHi: string }> = [
  { value: 'fog', labelEn: 'Fog', labelHi: 'कोहरा' },
  { value: 'ice', labelEn: 'Black Ice', labelHi: 'काली बर्फ' },
  { value: 'snow', labelEn: 'Snow', labelHi: 'बर्फ' },
  { value: 'waterlogging', labelEn: 'Waterlogging', labelHi: 'जलभराव' },
  { value: 'pothole', labelEn: 'Pothole', labelHi: 'गड्ढा' },
  { value: 'vehicle', labelEn: 'Parked / Broken Vehicle', labelHi: 'खड़ा वाहन' },
  { value: 'accident', labelEn: 'Accident', labelHi: 'दुर्घटना' },
  { value: 'closure', labelEn: 'Road Closure', labelHi: 'रास्ता बंद' },
  { value: 'fallen_object', labelEn: 'Fallen Object', labelHi: 'गिरी वस्तु' },
  { value: 'animal', labelEn: 'Animal on Road', labelHi: 'सड़क पर जानवर' },
  { value: 'obstruction', labelEn: 'Obstruction', labelHi: 'रुकावट' },
  { value: 'other', labelEn: 'Other', labelHi: 'अन्य' },
];

export const DETECTION_CATEGORIES: Array<{ value: DetectionCategory; labelEn: string; labelHi: string }> = [
  { value: 'truck', labelEn: 'Truck', labelHi: 'ट्रक' },
  { value: 'car', labelEn: 'Car', labelHi: 'कार' },
  { value: 'bus', labelEn: 'Bus', labelHi: 'बस' },
  { value: 'motorcycle', labelEn: 'Motorcycle', labelHi: 'मोटरसाइकिल' },
  { value: 'cattle', labelEn: 'Cattle', labelHi: 'मवेशी' },
  { value: 'animal_herd', labelEn: 'Animal Herd', labelHi: 'पशुओं का झुंड' },
  { value: 'other_obstacle', labelEn: 'Other Obstacle', labelHi: 'अन्य बाधा' },
];

export const NOTIFY_ON_OPTIONS: Array<{ value: NotifyOn; labelEn: string; labelHi: string }> = [
  { value: 'missed_checkin', labelEn: 'Missed Check-in', labelHi: 'छूटा चेक-इन' },
  { value: 'inactivity', labelEn: 'Prolonged Inactivity', labelHi: 'लंबे समय तक निष्क्रियता' },
  { value: 'manual_sos', labelEn: 'Manual SOS Alert', labelHi: 'मैनुअल SOS अलर्ट' },
];

export const SAFETY_STOP_WARNING = {
  en: 'Stop safely at the side of the road before using interactive controls.',
  hi: 'ऐप का उपयोग करने से पहले कृपया सड़क के किनारे सुरक्षित रूप से रुकें।',
};

export const EMERGENCY_DISCLAIMER = {
  en: 'Night Rider is a safety monitoring assistant, not an emergency service. It cannot detect every accident. In an emergency, call 112.',
  hi: 'नाइट राइडर एक सुरक्षा सहायक है, आपातकालीन सेवा नहीं। आपात स्थिति में 112 पर कॉल करें।',
};
