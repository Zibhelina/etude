/** One of a chat's pickers besides who it's with: the model, the reasoning effort, the speed. */
export interface ChatControl {
  id: string;
  name: string;
  category?: string;
  currentValue: string;
  options: { value: string; name: string; description?: string }[];
}

