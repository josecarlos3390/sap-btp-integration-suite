import com.sap.gateway.ip.core.customdev.util.Message

def Message processData(Message message) {
    def setCookie = message.getHeaders().get("Set-Cookie")

    String cookieHeader
    if (setCookie instanceof List) {
        cookieHeader = setCookie.collect { it.toString().split(";")[0] }.join("; ")
    } else if (setCookie != null) {
        cookieHeader = setCookie.toString().split(";")[0]
    }

    message.setProperty("SLSessionCookie", cookieHeader)
    return message
}