/** Whether a key belongs to what an input method is composing, such as Japanese. The
    Enter that ends it isn't meant for the page. Safari sends that one after it says
    that the composition is over, and only its old number, 229, tells what it was for. */
export const composing = ({ nativeEvent: e }: { nativeEvent: { isComposing?: boolean; keyCode?: number } }): boolean => !!e.isComposing || e.keyCode === 229;
