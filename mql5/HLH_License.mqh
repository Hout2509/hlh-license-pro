#ifndef HLH_LICENSE_MQH
#define HLH_LICENSE_MQH

input group "=== HLH LICENSE PRO ==="
input string HLH_Activation_Key = "";
input string HLH_API_URL = "https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/api/validate";
input int HLH_Check_Interval_Seconds = 900;

bool HLH_License_Active = false;

string HLH_JsonEscape(string value)
{
   StringReplace(value, "\\", "\\\\");
   StringReplace(value, "\"", "\\\"");
   StringReplace(value, "\r", "\\r");
   StringReplace(value, "\n", "\\n");
   StringReplace(value, "\t", "\\t");
   return value;
}

bool HLH_ValidateLicense()
{
   HLH_License_Active = false;
   if(StringLen(HLH_Activation_Key) < 10)
   {
      Print("HLH LICENSE: Activation key is missing.");
      return false;
   }

   string body =
      "{\"license_key\":\"" + HLH_JsonEscape(HLH_Activation_Key) +
      "\",\"product_code\":\"HLH-AUTO-MT5\",\"mt5_login\":\"" +
      IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) +
      "\",\"broker_server\":\"" +
      HLH_JsonEscape(AccountInfoString(ACCOUNT_SERVER)) + "\"}";

   char post[], result[];
   string response_headers;
   string headers = "Content-Type: application/json\r\n";
   int size = StringToCharArray(body, post, 0, WHOLE_ARRAY, CP_UTF8);
   if(size <= 1) return false;
   ArrayResize(post, size - 1);

   ResetLastError();
   int http = WebRequest("POST", HLH_API_URL, headers, 7000,
                         post, result, response_headers);
   if(http != 200)
   {
      Print("HLH LICENSE: Server unavailable. HTTP=", http,
            " MT5 error=", GetLastError());
      return false;
   }

   string answer = CharArrayToString(result, 0, -1, CP_UTF8);
   if(StringFind(answer, "\"valid\":true") < 0 ||
      StringFind(answer, "\"status\":\"active\"") < 0)
   {
      Print("HLH LICENSE: Validation failed. ", answer);
      return false;
   }

   HLH_License_Active = true;
   Print("HLH LICENSE: Verified successfully.");
   return true;
}

bool HLH_License_Init()
{
   HLH_License_Active = false;
   if(!HLH_ValidateLicense()) return false;
   int seconds = HLH_Check_Interval_Seconds;
   if(seconds < 60) seconds = 60;
   EventSetTimer(seconds);
   return true;
}

void HLH_License_Timer()
{
   HLH_ValidateLicense();
}

bool HLH_License_CanTrade()
{
   return HLH_License_Active;
}

void HLH_License_Deinit()
{
   EventKillTimer();
   HLH_License_Active = false;
}

#endif
