import com.sap.gateway.ip.core.customdev.util.Message

def Message processData(Message message) {
    // 1. Restaurar payload original
    def originalPayload = message.getProperty("propOriginalPayload")
    if (originalPayload != null) {
        message.setBody(originalPayload)
    }

    // 2. Guardar mensaje de error si aún no existe
    if (message.getProperty("propErrorMsg") == null) {
        def ex = message.getProperty("CamelExceptionCaught")
        message.setProperty("propErrorMsg", ex != null ? ex.getMessage() : "Error desconocido")
    }

    return message
}