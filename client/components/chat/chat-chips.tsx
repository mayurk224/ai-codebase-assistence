"use client";

import { Button } from "@/components/ui/button";

export function ChatChips({ onSelect }: { onSelect: (question: string) => void }) {
  return <div className="mt-6 flex flex-wrap justify-center gap-2">
    {["Explain the repository architecture", "Where does authentication happen?", "How can I run this project?"].map(question => (
      <Button key={question} variant="outline" className="h-auto min-h-11 whitespace-normal px-4 py-3 text-left" onClick={() => onSelect(question)}>{question}</Button>
    ))}
  </div>;
}
