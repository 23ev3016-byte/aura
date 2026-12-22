package app.aura.companion;

import java.util.regex.Pattern;

/** Kaunsa message Aura ko jaaye. Android ke bina bhi test ho sake, isliye alag. (Server: backend/messages.py) */
final class Messages {
    static final Pattern SECRET = Pattern.compile(
            "\\b(otp|one[- ]?time (pass(word|code)?|pin)|verification code|security code|cvv|upi pin|m?pin is|password)\\b|ओटीपी",
            Pattern.CASE_INSENSITIVE);

    private Messages() {}

    /** OTP / password phone se bahar hi nahi jaata. */
    static boolean worthSending(String sender, String text) {
        return sender != null && text != null && !sender.trim().isEmpty() && !text.trim().isEmpty()
                && !sender.trim().equalsIgnoreCase("WhatsApp") && !SECRET.matcher(text).find();
    }

    /** Pehli line bhejne wala, baaki message. */
    static String body(String sender, String text) {
        return sender.replaceAll("\\s+", " ").trim() + "\n" + (text.length() > 1500 ? text.substring(0, 1500) : text);
    }
}
