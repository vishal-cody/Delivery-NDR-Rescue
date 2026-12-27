// Shared by the call adapter and the server. These patterns help prevent
// accidental disclosure on screen or in a test case. The independent model
// vocabulary and server-built voice prompts remain the provider boundary.
export const explicitStop=/^(?:please[ ,]+)?(?:stop|unsubscribe|opt[ -]?out|स्टॉप|स्टाप|ஸ்டாப்|நிறுத்து)(?:[ ,]+please)?[. !।]*$/iu;

const contact=/@|\b(?:otp|one[- ]time (?:password|code)|passcode|password|bank details|card (?:number|details)|cvv|upi (?:id|pin)|phone number|mobile number|whats(?:app| app) number)\b|फ़ोन नंबर|फोन नंबर|मोबाइल नंबर|ओटीपी|தொலைபேசி|கடவுச்சொல்/iu;
const longNumber=/(?:\p{N}[\s().-]*){7,}/u;
const calendarDate=/\b(?:20\d\d[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]20\d\d)\b/g;
const location=/(?:\p{N}[\s().-]*){5,}|\b(?:street|flat|sector|colony|nagar|apartment|lane|road|house number|postcode|postal code|address|landmark|pincode|pin code)\b|पिन कोड|पिनकोड|मकान|फ्लैट|गली|தெரு|வீட்டு எண்|அஞ்சல் குறியீடு|முகவரி|பின்கோடு/iu;

export function dataKind(text) {
  const raw=text.normalize('NFC').replace(calendarDate,' ');
  if (contact.test(raw)||longNumber.test(raw)) return 'contact';
  if (location.test(raw)) return 'address';
}
