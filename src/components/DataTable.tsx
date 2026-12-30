import { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Inbox } from 'lucide-react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface Column<T> {
  key: string;
  header: string;
  hideOnMobile?: boolean;
  render?: (item: T) => ReactNode;
}

interface DataTableProps<T> {
  data: T[];
  columns: Column<T>[];
  onRowClick?: (item: T) => void;
}

function DataTable<T extends { id: string }>({ 
  data, 
  columns, 
  onRowClick 
}: DataTableProps<T>) {
  return (
    <motion.div 
      className="glass-card overflow-hidden relative"
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: 'easeOut' }}
    >
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="border-white/10 hover:bg-transparent">
              {columns.map((column) => (
                <TableHead 
                  key={column.key}
                  className={`text-muted-foreground font-medium whitespace-nowrap ${
                    column.hideOnMobile ? 'hidden sm:table-cell' : ''
                  }`}
                >
                  {column.header}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.map((item, index) => (
              <motion.tr 
                key={item.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ 
                  duration: 0.3, 
                  delay: Math.min(index, 8) * 0.03,
                  ease: 'easeOut'
                }}
                className={`border-b border-white/[0.07] transition-colors last:border-0 hover:bg-white/[0.045] group ${onRowClick ? 'cursor-pointer' : ''}`}
                onClick={() => onRowClick?.(item)}
              >
                {columns.map((column) => (
                  <TableCell 
                    key={column.key} 
                    className={`py-3 sm:py-4 transition-colors duration-150 ${
                      column.hideOnMobile ? 'hidden sm:table-cell' : ''
                    }`}
                  >
                    {column.render 
                      ? column.render(item) 
                      : (item as Record<string, unknown>)[column.key] as ReactNode
                    }
                  </TableCell>
                ))}
              </motion.tr>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Empty state */}
      {data.length === 0 && (
        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="flex flex-col items-center gap-3 py-12 text-center text-sm text-muted-foreground"
        >
          <Inbox className="h-8 w-8 opacity-50" strokeWidth={1.5} />
          Nenhum dado encontrado
        </motion.div>
      )}
    </motion.div>
  );
}

export default DataTable;
